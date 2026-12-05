"""Staff can't bill more than the stock; Admin is warned but can save."""
import asyncio, re
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        async def login(u):
            await pg.wait_for_selector('.auth-card')
            await pg.locator('.af input').nth(0).fill(u); await pg.locator('.af input').nth(1).fill('demo1234')
            await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(900)
        await pg.goto(URL); await login('counter')
        await pg.locator('.tab', has_text='New').first.click(); await pg.wait_for_timeout(400)
        name = 'Lal Ghora Special Sattu 500 g'   # demo stock: 8
        await pg.locator(f'.pack[aria-label="{name}"]').click(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        line = pg.locator('.line', has_text='Lal Ghora Special Sattu')
        for _ in range(12): await line.locator('[aria-label="plus"]').click()
        check('Staff: + stops at the stock (8)', await line.locator('.qty').input_value() == '8', await line.locator('.qty').input_value())
        await line.locator('.qty').fill('11'); await pg.wait_for_timeout(300)
        save = pg.locator('button:visible', has_text='Save Bill').first
        msg = await pg.locator('.paybar, .panel').filter(has_text='in stock').last.inner_text()
        check('Staff: typing 11 shows "Only 8 … in stock" and Save is off', await save.is_disabled() and 'Only 8 of Lal Ghora Special Sattu 500 g in stock' in msg, msg[-300:])
        await line.locator('.qty').fill('8'); await pg.wait_for_timeout(300)
        check('Staff: exactly the stock is allowed', not await save.is_disabled())
        await pg.locator('button:visible', has_text='Log out').first.click(); await pg.wait_for_timeout(600)
        await login('titu')
        await pg.locator('.tab', has_text='New').first.click(); await pg.wait_for_timeout(400)
        await pg.locator(f'.pack[aria-label="{name}"]').click(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        line = pg.locator('.line', has_text='Lal Ghora Special Sattu')
        await line.locator('.qty').fill('11'); await pg.wait_for_timeout(300)
        save = pg.locator('button:visible', has_text='Save Bill').first
        body = await pg.locator('body').inner_text()
        check('Admin: warned but can still save', not await save.is_disabled() and 'you can still save as Admin' in body)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
