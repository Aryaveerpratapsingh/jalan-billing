"""Back button: Manage sections, sheets, Home, exit toast — the page must never reload."""
import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(ok); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:200]))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 390, 'height': 844})
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        await pg.evaluate('window.__alive = 1')
        alive = lambda: pg.evaluate('window.__alive === 1')
        await pg.locator('.nav-item', has_text='Manage').click(); await pg.wait_for_selector('.manage-menu')
        for name in ['Settings', 'Customers', 'Settings', 'Users', 'Settings']:
            await pg.locator('.menu-row', has_text=name).first.click(); await pg.wait_for_selector('.subpage')
            await pg.go_back(); await pg.wait_for_timeout(300)
            check(f'Back from {name} returns to the Manage menu, no reload', await pg.locator('.manage-menu').count() == 1 and await alive())
        # on-screen back arrow, then phone back
        await pg.locator('.menu-row', has_text='Settings').click(); await pg.wait_for_selector('.subpage')
        await pg.locator('[aria-label="Back to Manage"]').click(); await pg.wait_for_timeout(300)
        await pg.locator('.menu-row', has_text='Customers').click(); await pg.wait_for_selector('.subpage')
        await pg.go_back(); await pg.wait_for_timeout(300)
        check('Arrow back then phone back still fine', await pg.locator('.manage-menu').count() == 1 and await alive())
        # sheet closed with X, then phone back goes Home (not out of the app)
        await pg.locator('.avatar-btn').click(); await pg.wait_for_selector('.sheet')
        await pg.locator('.sheet [aria-label="Close"]').click(); await pg.wait_for_timeout(500)
        await pg.go_back(); await pg.wait_for_timeout(400)
        check('After closing a sheet with ✕, back goes Home', await pg.locator('.hero-card').count() == 1 and await alive())
        await pg.go_back(); await pg.wait_for_timeout(400)
        check('Back on Home shows "press back again"', 'Press back again' in await pg.locator('body').inner_text() and await alive())
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
