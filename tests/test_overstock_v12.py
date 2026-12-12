"""Billing is never blocked by stock: anyone can bill past it (stock goes minus), with a warning."""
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
        await pg.locator(f'.pack[aria-label="{name}"]').click(); await pg.keyboard.type('20'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        line = pg.locator('.line', has_text='Lal Ghora Special Sattu')
        check('Staff: pop-up adds 20 with only 8 in stock', await line.locator('.qty').input_value() == '20', await line.locator('.qty').input_value())
        for _ in range(12): await line.locator('[aria-label="plus"]').click()
        check('Staff: + goes past the stock (32)', await line.locator('.qty').input_value() == '32', await line.locator('.qty').input_value())
        await line.locator('.qty').fill('11'); await pg.wait_for_timeout(300)
        save = pg.locator('button:visible', has_text='Save Bill').first
        body = await pg.locator('body').inner_text()
        check('Staff: 11 with 8 in stock shows a warning but Save is ON', not await save.is_disabled() and 'Only 8 pkt of Lal Ghora Special Sattu 500 g in stock' in body and 'stock will go minus' in body, body[-300:])
        await save.click(); await pg.wait_for_timeout(900)
        body = await pg.locator('body').inner_text()
        check('Staff: the bill actually saves', 'JFM/' in body, body[:300])
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
