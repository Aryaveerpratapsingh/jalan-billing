"""Everything in kilos (Titu, 5 Dec): stock in kg, one tap on the bill = 1 kg, rates per kg, no packets anywhere."""
import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        tab = lambda n: pg.locator('.tab', has_text=n).first.click()
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(900)
        await tab('Manage'); await pg.wait_for_timeout(400); await pg.locator('.manage-nav .fam-chip', has_text='Products & rates').first.click()
        await pg.locator('.prods-add').click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pform input').first.fill('Dhokla Besan'); await pg.locator('.pform input[aria-label="Pack size"]').fill('200 g')
        await pg.locator('.seg3 .seg-btn', has_text='Loose').click()
        await pg.locator('.pf-rate', has_text='Retail').locator('input').fill('163')
        await pg.locator('[aria-label="Charge GST"]').click()
        await pg.locator('.fpage-save').click(); await pg.wait_for_timeout(600)
        # stock in kg
        await tab('Stock'); await pg.wait_for_timeout(500)
        sel = pg.locator('form.panel select').first
        val = await sel.evaluate("s => [...s.options].find(o => o.text.includes('Dhokla Besan')).value"); await sel.select_option(value=val)
        box = pg.locator('form.panel .qb').first
        check('Stock box is in Kg (no packets)', (await box.inner_text()).startswith('Kg') and await pg.locator('input[aria-label="packets"]').count() == 0)
        await box.locator('input').fill('10')
        await pg.locator('button.btn.primary.big:visible').first.click(); await pg.wait_for_timeout(700)
        body = await pg.locator('body').inner_text()
        check('Saved as "+10 kg", stock shows 10 kg', '+10 kg' in body and 'packet' not in body.lower(), body[-400:])
        # billing in kg
        await tab('New bill'); await pg.wait_for_timeout(500)
        dk = pg.locator('.pack[aria-label="Dhokla Besan 200 g"]')
        dt = await dk.inner_text()
        check('Product shows ₹163.00/kg and stock 10 kg', '₹163.00/kg' in dt and '10 kg' in dt, dt)
        await dk.click(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        line = pg.locator('.line', has_text='Dhokla Besan')
        lt = await line.inner_text()
        check('One tap = 1 kg = ₹163 (5 × 200 g at the 1 kg rate)', await line.locator('.qty').input_value() == '1' and '₹163.00' in lt and '1 kg' in lt, lt)
        await line.locator('button', has_text='+5 kg').click(); await pg.wait_for_timeout(200)
        check('"+5 kg" adds 5 kg: 6 kg = ₹978', await line.locator('.qty').input_value() == '6' and '₹978.00' in await line.inner_text())
        await line.locator('.qty').fill('2.5'); await pg.wait_for_timeout(200)
        check('Typing kg from the parchi works: 2.5 kg = ₹407.50', '₹407.50' in await line.inner_text())
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
