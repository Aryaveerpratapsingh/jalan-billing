"""GST on bills: per-line GST %, taxable value, CGST/SGST, round-off, total; GST % edit + log; GST mode setting."""
import asyncio, re
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(n, ok, d=''):
    R.append(ok); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
money = lambda s: float(re.sub(r'[^0-9.\-]', '', s) or 0)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(900)
        # new bill: walk-in, 3 x Besan 1 kg
        await pg.locator('.tab', has_text='New').first.click(); await pg.wait_for_timeout(500)
        await pg.locator('.pack[aria-label="Chana Besan 1 kg"]').click(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        await pg.locator('.line .qty').first.fill('3'); await pg.wait_for_timeout(300)
        pay = await pg.locator('.paybar').inner_text()
        check('Line shows GST %', 'GST 5%' in await pg.locator('.line').first.inner_text())
        check('Taxable value, CGST and SGST shown', all(x in pay for x in ['Taxable value', 'CGST', 'SGST']), pay)
        sub = money(await pg.locator('.paybar .sum-row').first.locator('.num').inner_text())
        tot = money(await pg.locator('.total-row .total').inner_text())
        check('Total = subtotal + 5% GST, rounded to ₹1', tot == round(sub * 1.05 + 1e-9), (sub, tot))
        await pg.locator('button:visible', has_text='Save Bill').first.click(); await pg.wait_for_selector('.receipt'); await pg.wait_for_timeout(500)
        rc = await pg.locator('.receipt').first.inner_text()
        check('Printed bill has GST column, CGST/SGST 2.5%, total', 'GST' in rc and 'CGST 2.5%' in rc and 'SGST 2.5%' in rc and 'Taxable value' in rc, rc[:500])
        check('Printed bill number is daily format', re.search(r'JFM/\d{6}/\d{3}', rc) is not None, rc[:200])
        await pg.locator('.receipt').first.screenshot(path='/tmp/shots/v9_receipt.png')
        await pg.locator('.panel .row-btns button', has_text='New Bill').click(); await pg.wait_for_timeout(300)
        # manage: change GST %, see log
        await pg.locator('.tab', has_text='Manage').first.click(); await pg.wait_for_timeout(500)
        await pg.locator('.manage-nav .fam-chip', has_text='Products & rates').first.click()
        await pg.wait_for_timeout(500)
        card = pg.locator('.prod-card', has_text='Chana Besan').filter(has_text='1 kg').first
        await card.click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pform .chip', has_text='12%').click()
        await pg.locator('.pf-actions .btn.primary').click(); await pg.wait_for_timeout(700)
        check('Product card shows new GST 12%', 'GST 12%' in await card.inner_text(), await card.inner_text())
        await card.click(); await pg.wait_for_selector('.pform')
        hist = await pg.locator('.pf-history').inner_text()
        check('Change log shows GST % 5 → 12 by Titu', re.search(r'GST %: 5 → 12', hist) is not None and 'Titu' in hist, hist)
        await pg.locator('.pf-actions .btn.ghost').click(); await pg.wait_for_timeout(300)
        # settings: GST mode
        await pg.locator('.tab', has_text='Manage').first.click(); await pg.wait_for_timeout(300)
        await pg.locator('.manage-nav .fam-chip', has_text='Settings').first.click()
        await pg.wait_for_timeout(500)
        opts = await pg.locator('select').filter(has_text='Add GST on top').locator('option').all_inner_texts()
        check('Settings: GST mode choices', any('Add GST on top' in o for o in opts) and any('include GST' in o for o in opts) and any('No GST' in o for o in opts), opts)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
