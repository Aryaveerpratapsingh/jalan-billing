"""v11: GST switch per product; out-of-stock worked out from stock (staff blocked, Admin warned, back after stock in)."""
import asyncio, re
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(n, ok, d=''):
    R.append(ok); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        async def login(u):
            await pg.wait_for_selector('.auth-card')
            await pg.locator('.af input').nth(0).fill(u); await pg.locator('.af input').nth(1).fill('demo1234')
            await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(900)
        async def logout():
            await pg.locator('button:visible', has_text='Log out').first.click(); await pg.wait_for_timeout(700)
        async def tab(name):
            await pg.locator('.tab', has_text=name).first.click(); await pg.wait_for_timeout(500)
        await pg.goto(URL); await login('titu')

        # new product, GST off, no stock
        await tab('Manage'); await pg.locator('.manage-nav .fam-chip', has_text='Products & rates').first.click()
        await pg.locator('.prods-add').click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pform input').first.fill('Zero Atta'); await pg.locator('.pform .chip', has_text='1 kg').click()
        await pg.locator('.pf-rate', has_text='Retail').locator('input').fill('50')
        check('GST is on by default and asks for a GST %', 'Choose the GST %' in await pg.locator('.pf-todo').inner_text())
        await pg.locator('[aria-label="Charge GST"]').click()
        check('Switching GST off hides the GST % buttons', await pg.locator('.pform .chip', has_text='18%').count() == 0)
        await pg.locator('.fpage-save').click(); await pg.wait_for_timeout(700)
        card = pg.locator('.prod-card', has_text='Zero Atta')
        ct = await card.inner_text()
        check('Card shows No GST and Out of stock', 'No GST' in ct and 'Out of stock' in ct, ct)
        check('"Out of stock" filter appears', await pg.locator('.fam-chip', has_text='Out of stock').count() == 1)

        # admin bills it with a warning, no GST on the line
        await tab('New bill')
        pack = pg.locator('.pack[aria-label="Zero Atta 1 kg"]')
        check('Billing shows Out of stock on the product', 'Out of stock' in await pack.inner_text())
        await pack.click(); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        body = await pg.locator('body').inner_text()
        check('Admin can still add it, with a warning', 'billed anyway' in body and await pg.locator('.line').count() == 1, body[-400:])
        check('Line warns it is more than stock', 'More than stock' in await pg.locator('.line').first.inner_text())
        check('GST off: line shows GST 0%', 'GST 0%' in await pg.locator('.line').first.inner_text())
        await pg.locator('.line .qty').first.fill('')
        await pg.locator('button:visible', has_text=re.compile('Clear|New Bill|Reset')).first.click() if await pg.locator('button:visible', has_text=re.compile('^Clear')).count() else None
        await logout()

        # counter staff can still bill a 0-stock product (stock goes minus), with a warning
        await login('counter'); await tab('New bill')
        await pg.locator('.pack[aria-label="Zero Atta 1 kg"]').click(); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        body = await pg.locator('body').inner_text()
        check('Counter staff: out-of-stock product can be billed, with a warning', await pg.locator('.line', has_text='Zero Atta').count() == 1 and 'billed anyway' in body, body[-300:])
        await logout()

        # stock in -> available again by itself
        await login('titu'); await tab('Stock')
        sel = pg.locator('select').filter(has_text='Zero Atta').first
        val = await sel.evaluate("s => [...s.options].find(o => o.text.includes('Zero Atta')).value")
        await sel.select_option(value=val)
        await pg.locator('input[inputmode="decimal"]:visible').first.fill('10')
        await pg.locator('button.btn.primary.big:visible').first.click(); await pg.wait_for_timeout(700)
        await tab('New bill')
        pt = await pg.locator('.pack[aria-label="Zero Atta 1 kg"]').inner_text()
        check('After stock in it is available again (Stock: 10)', 'Stock' in pt and '10' in pt and 'Out of stock' not in pt, pt)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
