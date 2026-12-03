import re, sys
from playwright.sync_api import sync_playwright, expect

URL = 'file:///home/claude/jfm-billing/app/dist-demo/index.html'
OUT = '/home/claude/jfm-tests/shots'
errors = []
results = []

def ok(name, cond):
    results.append(('PASS' if cond else 'FAIL', name))

def btn(page, text):
    return page.get_by_role('button', name=text)

def prod(page, name, pack):
    return page.locator('.prod', has_text=name).filter(has_text=pack).first

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 390, 'height': 844})
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL)
    page.screenshot(path=f'{OUT}/01_login.png', full_page=True)

    # ---- Counter staff ----
    btn(page, 'Counter Staff').click()
    page.wait_for_selector('.prod')
    page.screenshot(path=f'{OUT}/02_newbill_mobile.png', full_page=True)
    ok('staff sees 4 tabs', page.locator('.tab').count() == 4)

    # Walk-in: 2 x Sattu 500g + 1 x Besan 1kg = 234
    prod(page, 'Sattu Pro', '500 g').click(); prod(page, 'Sattu Pro', '500 g').click()
    prod(page, 'Chana Besan', '1 kg').click()
    ok('walk-in total 318', page.locator('.total >> visible=true').inner_text().strip() == '₹318.00')
    ok('credit disabled for cash customer', btn(page, 'Credit / उधार').is_disabled())
    page.screenshot(path=f'{OUT}/03_cart_mobile.png', full_page=True)
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.receipt >> visible=true')
    rtxt = page.locator('.receipt >> visible=true').inner_text()
    ok('bill 1 number', 'JFM/26-27/000001' in rtxt)
    ok('bill 1 total on receipt', '₹318.00' in rtxt)
    page.screenshot(path=f'{OUT}/04_receipt.png', full_page=True)
    btn(page, 'New Bill / नया बिल').last.click()

    # Distributor on credit: 10 x Besan 1kg at 96.80 = 968
    page.fill('#cust-name', 'sharma')
    page.locator('.pick', has_text='Sharma').click()
    ok('distributor rate shown', '₹105.60' in prod(page, 'Chana Besan', '1 kg').inner_text())
    prod(page, 'Chana Besan', '1 kg').click()
    page.locator('.qty').first.fill('10')
    btn(page, 'Credit / उधार').click()
    ok('distributor total 1056', page.locator('.total >> visible=true').inner_text().strip() == '₹1,056.00')
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.receipt >> visible=true')
    ok('bill 2 number', 'JFM/26-27/000002' in page.locator('.receipt >> visible=true').inner_text())
    btn(page, 'New Bill / नया बिल').last.click()

    # Today's bills
    page.locator('.tab', has_text="Bills / बिल").click()
    page.wait_for_selector('.bill-row >> visible=true')
    summ = page.locator('.summary >> visible=true').inner_text()
    ok('summary 2 bills, cash 318, credit 1056', '2' in summ and '₹318.00' in summ and '₹1,056.00' in summ)
    page.screenshot(path=f'{OUT}/05_today_mobile.png', full_page=True)
    page.locator('.bill-row', has_text='000001').click()
    ok('staff cannot see cancel', page.locator('.cancel-box').count() == 0)
    btn(page, 'Back').first.click()

    # Stock in: Sattu 1kg +50 -> 150
    page.locator('.tab', has_text='Stock In').click()
    page.wait_for_selector('select >> visible=true')
    sel = page.locator('select')
    sel.select_option(label='Maida 500 g')
    page.get_by_label(re.compile('Quantity received')).fill('50')
    btn(page, 'Add Stock').click()
    page.wait_for_selector('.success >> visible=true')
    row = page.locator('.stock-table >> visible=true').locator('tr', has_text='Maida 500 g').inner_text()
    ok('stock Maida 500g = 150', '150' in row)
    row2 = page.locator('.stock-table >> visible=true').locator('tr', has_text='Chana Besan 1 kg').inner_text()
    ok('stock Besan 1kg = 89', '89' in row2)

    # Close day: expected 318, counted 310 -> short 8
    page.locator('.tab', has_text='Close Day').click()
    page.wait_for_selector('.stock-table >> visible=true')
    page.get_by_label(re.compile('Cash counted')).fill('310')
    ok('diff shows short -8', 'Short' in page.locator('.diff >> visible=true').inner_text() and '-8' in page.locator('.diff >> visible=true').inner_text())
    btn(page, 'Close Day / दिन बंद करें').last.click()
    page.get_by_role('button', name='Confirm / पुष्टि करें', exact=True).click()
    page.wait_for_selector('h2 >> visible=true')
    page.screenshot(path=f'{OUT}/06_closed_staff.png', full_page=True)
    ok('staff has no reopen button', btn(page, 'Reopen Day').count() == 0)

    # Billing after close must fail
    page.locator('.tab', has_text='New Bill').click()
    prod(page, 'Chana Besan', '500 g').click()
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.error >> visible=true')
    ok('billing blocked after close', 'Today is already closed' in page.locator('.error >> visible=true').inner_text())

    # ---- Owner ----
    btn(page, 'Log out').click()
    btn(page, 'Owner').click()
    page.wait_for_selector('.prod')
    page.locator('.tab', has_text="Bills / बिल").click()
    page.locator('.bill-row', has_text='000001').click()
    ok('owner sees cancel', page.locator('.cancel-box').count() == 1)
    ok('cancel needs reason', btn(page, 'Confirm cancel').is_disabled())
    page.get_by_placeholder(re.compile('Reason')).fill('Customer returned goods')
    btn(page, 'Confirm cancel').click()
    page.wait_for_selector('.error >> visible=true')
    ok('cancel blocked on closed day', 'closed' in page.locator('.error >> visible=true').inner_text())
    # Owner reopens, then cancels
    page.locator('.tab', has_text='Close Day').click()
    btn(page, 'Reopen Day').click()
    page.wait_for_selector('.success >> visible=true')
    page.locator('.tab', has_text="Bills / बिल").click()
    page.locator('.bill-row', has_text='000001').click()
    page.get_by_placeholder(re.compile('Reason')).fill('Customer returned goods')
    btn(page, 'Confirm cancel').click()
    page.wait_for_selector('.success >> visible=true')
    ok('cancel works after reopen', 'Bill cancelled' in page.locator('.success >> visible=true').inner_text())
    summ = page.locator('.summary >> visible=true').inner_text()
    ok('summary now 1 bill, cash 0', '₹0.00' in summ)

    # Big POS screen layout
    page.set_viewport_size({'width': 1366, 'height': 768})
    page.locator('.tab', has_text='New Bill').click()
    prod(page, 'Sooji', '500 g').click(); prod(page, 'Lal Ghora', '10 kg').click()
    page.fill('#cust-name', 'agarwal')
    page.locator('.pick', has_text='Agarwal').click()
    ok('credit disabled for Agarwal (no udhaar)', btn(page, 'Credit / उधार').is_disabled())
    page.screenshot(path=f'{OUT}/07_newbill_pos_screen.png')
    btn(page, 'Save Bill').click()
    page.wait_for_selector('.receipt >> visible=true')
    page.screenshot(path=f'{OUT}/08_receipt_pos.png')
    b.close()

for r in results:
    print(r[0], '-', r[1])
print('console errors:', errors if errors else 'none')
print('TOTAL', sum(1 for r in results if r[0] == 'PASS'), 'pass /', len(results))
