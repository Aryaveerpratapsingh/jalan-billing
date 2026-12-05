"""9.5: tapping a product opens a quantity pop-up (number pad, quick buttons, Enter adds); barcode scan still adds 1."""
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
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(900)
        await pg.locator('.tab', has_text='New').first.click(); await pg.wait_for_timeout(500)
        besan = pg.locator('.pack[aria-label="Chana Besan 1 kg"]')

        await besan.click(); await pg.wait_for_timeout(200)
        check('Tapping a product opens the quantity pop-up', await pg.locator('.qty-modal').count() == 1)
        check('Pop-up starts at 1', await pg.locator('.qty-big').input_value() == '1')
        check('Nothing added before confirming', await pg.locator('.line').count() == 0)
        # number pad: 1, 2 -> 12 (first key replaces the default 1)
        await pg.locator('.keypad .key', has_text=re.compile('^1$')).click()
        await pg.locator('.keypad .key', has_text=re.compile('^2$')).click()
        check('Number pad types 12', await pg.locator('.qty-big').input_value() == '12')
        await pg.locator('.keypad .key[aria-label="delete"]').click()
        check('Delete key removes a digit', await pg.locator('.qty-big').input_value() == '1')
        await pg.locator('.qty-quick .btn', has_text=re.compile('^25$')).click()
        check('Quick button sets 25', await pg.locator('.qty-big').input_value() == '25')
        await pg.locator('.qty-add').click(); await pg.wait_for_timeout(200)
        check('Add to bill adds 25', await pg.locator('.line .qty').first.input_value() == '25' and await pg.locator('.qty-modal').count() == 0)

        # again: typing on the keyboard + Enter adds on top
        await besan.click(); await pg.wait_for_timeout(150)
        check('Shows what is already on the bill', 'Already on bill' in await pg.locator('.qty-modal').inner_text())
        await pg.keyboard.type('5'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        check('Keyboard 5 + Enter makes it 30', await pg.locator('.line .qty').first.input_value() == '30')

        # Escape / Cancel adds nothing
        await besan.click(); await pg.wait_for_timeout(150)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
        check('Escape closes without adding', await pg.locator('.qty-modal').count() == 0 and await pg.locator('.line .qty').first.input_value() == '30')
        await besan.click(); await pg.wait_for_timeout(150)
        await pg.locator('.qty-actions .btn', has_text='Cancel').click(); await pg.wait_for_timeout(150)
        check('Cancel closes without adding', await pg.locator('.qty-modal').count() == 0 and await pg.locator('.line .qty').first.input_value() == '30')

        # zero cannot be added
        await besan.click(); await pg.wait_for_timeout(150)
        await pg.locator('.qty-big').fill('0')
        check('Add is disabled for 0', await pg.locator('.qty-add').is_disabled())
        await pg.keyboard.press('Escape')

        # amount preview
        await pg.locator('.pack[aria-label="Sattu Pro 500 g"]').click(); await pg.wait_for_timeout(150)
        await pg.locator('.qty-big').fill('4'); await pg.wait_for_timeout(100)
        check('Shows the amount for the quantity', '=' in await pg.locator('.qty-amt').inner_text() and '₹' in await pg.locator('.qty-amt').inner_text())
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        check('Second product added with 4', await pg.locator('.line').count() == 2)

        # existing line controls still work
        await pg.locator('.line').first.locator('button', has_text='+5').click(); await pg.wait_for_timeout(150)
        check('+5 on the line still works', await pg.locator('.line .qty').first.input_value() == '35')
        check('No page errors', not errors, errors)
        await b.close()
    print(f'{sum(R)}/{len(R)} passed')
    raise SystemExit(0 if all(R) else 1)

asyncio.run(main())
