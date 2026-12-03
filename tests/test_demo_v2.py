import re
from playwright.sync_api import sync_playwright

URL = 'file:///home/claude/jfm-billing/app/dist-demo/index.html'
OUT = '/home/claude/jfm-tests/shots'
errors, results = [], []

def ok(name, cond):
    results.append(('PASS' if cond else 'FAIL', name))

def btn(page, text, exact=False):
    return page.get_by_role('button', name=text, exact=exact)

def prod(page, name, pack):
    return page.locator('.prod >> visible=true', has_text=name).filter(has_text=pack).first

def vis(page, sel):
    return page.locator(sel + ' >> visible=true')

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 1366, 'height': 900})
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL)

    # ---------- Counter staff ----------
    btn(page, 'Counter Staff').click()
    page.wait_for_selector('.prod')
    ok('tab is called Bills', page.locator('.tab', has_text='Bills / बिल').count() == 1)
    ok('empty name = walk-in, Retail', 'Walk-in customer' in vis(page, '.cust-chosen').inner_text() and 'Retail' in vis(page, '.cust-chosen').inner_text())

    # Suggestions: frequent buyers first
    page.fill('#cust-name', 'sh')
    page.wait_for_selector('.pick >> visible=true')
    names = [x.strip() for x in vis(page, '.pick .pick-name').all_inner_texts()]
    ok('typing "sh" suggests Sharma first, then Shiv', names[:2] == ['Sharma Traders (DUMMY)', 'Shiv Mishthan Bhandar (DUMMY)'])
    page.screenshot(path=f'{OUT}/v2_01_suggest.png')
    page.locator('.pick', has_text='Sharma').click()
    ok('Sharma picked -> Distributor rates', '₹105.60' in prod(page, 'Chana Besan', '1 kg').inner_text())
    ok('credit allowed for Sharma', btn(page, 'Credit / उधार').is_enabled())

    # New customer typed by staff, Upper Bazar -> flagged
    btn(page, 'Clear / साफ़ करें', exact=True).first.click()
    page.fill('#cust-name', 'Mohan Lal')
    page.wait_for_selector('.new-cust >> visible=true')
    page.locator('.type-pick', has_text='Upper Bazar').click()
    ok('staff sees approval warning', 'approval' in vis(page, '.warn-note').inner_text())
    ok('new Upper Bazar rates shown', '₹110.40' in prod(page, 'Chana Besan', '1 kg').inner_text())
    ok('no credit for new customer', btn(page, 'Credit / उधार').is_disabled())
    page.locator('.new-cust input').fill('9123456789')
    prod(page, 'Chana Besan', '1 kg').click()
    page.screenshot(path=f'{OUT}/v2_02_new_customer.png')
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.receipt >> visible=true')
    r = vis(page, '.receipt').inner_text()
    ok('receipt prints name Mohan Lal', 'Mohan Lal' in r)
    ok('receipt prints type Upper Bazar', 'Upper Bazar' in r)
    btn(page, 'New Bill / नया बिल').last.click()

    # Discount as staff: 318 subtotal, limit 5% = 15.90
    prod(page, 'Sattu Pro', '500 g').click(); prod(page, 'Sattu Pro', '500 g').click()
    prod(page, 'Chana Besan', '1 kg').click()
    page.locator('.disc-input').fill('20')
    ok('₹20 discount blocked for staff (limit 15.90)', 'above your limit' in vis(page, '.paybar .error').inner_text() and btn(page, 'Save Bill').is_disabled())
    page.locator('.seg button', has_text='%').click()
    page.locator('.disc-input').fill('5')
    ok('5% = 15.90 off, total 302.10', vis(page, '.total').inner_text().strip() == '₹302.10')
    page.get_by_placeholder(re.compile('Discount reason')).fill('regular buyer')
    page.screenshot(path=f'{OUT}/v2_03_discount.png')
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.receipt >> visible=true')
    r = vis(page, '.receipt').inner_text()
    ok('receipt shows subtotal 318', '₹318.00' in r)
    ok('receipt shows discount 15.90', '₹15.90' in r)
    ok('receipt total 302.10', '₹302.10' in r)
    page.screenshot(path=f'{OUT}/v2_04_receipt_discount.png')
    btn(page, 'New Bill / नया बिल').last.click()

    # Bills section as staff
    page.locator('.tab', has_text='Bills / बिल').click()
    page.wait_for_selector('.bill-row >> visible=true')
    ok('staff has no date picker', page.locator('input[type=date] >> visible=true').count() == 0)
    ok('Mohan Lal bill flagged pending', 'approval pending' in vis(page, '.bill-row').filter(has_text='Mohan').inner_text())
    ok('discount total shown 15.90', '₹15.90' in vis(page, '.summary').inner_text())
    page.get_by_placeholder(re.compile('Search name')).fill('mohan')
    ok('search filters to 1 bill', vis(page, '.bill-row').count() == 1)
    page.screenshot(path=f'{OUT}/v2_05_bills_staff.png')

    # ---------- Owner ----------
    btn(page, 'Log out').click()
    btn(page, 'Owner').click()
    page.wait_for_selector('.prod')
    page.locator('.tab', has_text='Bills / बिल').click()
    page.wait_for_selector('.bill-row >> visible=true')
    ok('owner has date picker', page.locator('input[type=date] >> visible=true').count() == 1)
    vis(page, '.bill-row').filter(has_text='Mohan').click()
    btn(page, 'Approve customer').click()
    page.wait_for_selector('.success >> visible=true')
    ok('owner approved Mohan Lal', 'Customer approved' in vis(page, '.success').inner_text())
    ok('approve button gone', btn(page, 'Approve customer').count() == 0)
    btn(page, 'Back').first.click()
    ok('pending flag cleared in list', 'approval pending' not in vis(page, '.bill-list').inner_text())

    # Owner gives 20% (no staff limit)
    page.locator('.tab', has_text='New Bill').click()
    prod(page, 'Chana Besan', '1 kg').click()
    page.locator('.seg button', has_text='%').click()
    page.locator('.disc-input').fill('20')
    ok('owner sees no limit line', page.locator('text=Your discount limit >> visible=true').count() == 0)
    ok('owner 20% -> total 96', vis(page, '.total').inner_text().strip() == '₹96.00')
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.receipt >> visible=true')
    ok('owner discounted bill saved', '₹96.00' in vis(page, '.receipt').inner_text())
    btn(page, 'New Bill / नया बिल').last.click()

    # Mohan now a frequent buyer suggestion with 1 bill
    page.fill('#cust-name', 'mo')
    page.wait_for_selector('.pick >> visible=true')
    ok('Mohan Lal now suggested', 'Mohan Lal' in vis(page, '.pick-list').inner_text())

    # Phone width check
    page.set_viewport_size({'width': 390, 'height': 844})
    page.fill('#cust-name', 'Naya Grahak')
    page.screenshot(path=f'{OUT}/v2_06_phone_new_customer.png', full_page=True)
    b.close()

for r in results:
    print(r[0], '-', r[1])
print('console errors:', errors if errors else 'none')
print('TOTAL', sum(1 for r in results if r[0] == 'PASS'), 'pass /', len(results))
