"""v13: a cashier opening the app tells the server once a day (Galla chalu ping); admins never do; switch exists."""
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
        async def login(u):
            await pg.wait_for_selector('.auth-card')
            await pg.locator('.af input').nth(0).fill(u); await pg.locator('.af input').nth(1).fill('demo1234')
            await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(1000)
        calls = lambda: pg.evaluate('window.__jfmCheckins || 0')
        await pg.goto(URL); await login('titu')
        check('Admin login: no check-in call', await calls() == 0, await calls())
        await pg.locator('button:visible', has_text='Log out').first.click(); await pg.wait_for_timeout(600)
        await login('counter')
        check('Cashier opens the app: one check-in call', await calls() == 1, await calls())
        await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(300)
        check('Coming back to the app the same day: no second call', await calls() == 1, await calls())
        check('Remembers today on this device', await pg.evaluate("Object.keys(localStorage).some(k => k.startsWith('jalan.checkin.'))"))
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
