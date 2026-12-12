"""v12: Profile -> Notifications page, alert switches saved per person, notification link opens a bill."""
import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(ok); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7']); pg = await ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        await pg.locator('.avatar-btn').tap(); await pg.wait_for_selector('.sheet')
        await pg.locator('.menu-row', has_text='Notifications').tap(); await pg.wait_for_selector('.fpage')
        txt = await pg.locator('.fpage').inner_text()
        check('Notifications page opens from Profile', 'Off for this phone' in txt and 'Which alerts' in txt, txt[:300])
        check('All 11 alert switches shown, all on', await pg.locator('.notif-row .switch.on').count() == 11)
        await pg.locator('[aria-label="Big discount"]').tap(); await pg.wait_for_timeout(400)
        check('Switching one off', await pg.locator('[aria-label="Big discount"]').get_attribute('aria-checked') == 'false')
        await pg.locator('.fpage-head [aria-label="Back"]').tap(); await pg.wait_for_timeout(400)
        await pg.locator('.avatar-btn').tap(); await pg.wait_for_selector('.sheet')
        await pg.locator('.menu-row', has_text='Notifications').tap(); await pg.wait_for_selector('.fpage')
        check('Choice is remembered', await pg.locator('[aria-label="Big discount"]').get_attribute('aria-checked') == 'false' and await pg.locator('.notif-row .switch.on').count() == 10)
        if await pg.locator('.btn.big', has_text='Switch on').count():
            await pg.locator('.btn.big', has_text='Switch on').tap(); await pg.wait_for_timeout(800)
        check('Explains clearly when it cannot switch on here (no crash)', await pg.locator('.fpage .error').count() >= 1, await pg.locator('.fpage').inner_text())
        await pg.go_back(); await pg.wait_for_timeout(400)
        check('Phone back closes the page', await pg.locator('.fpage').count() == 0)
        # a notification link opens the bill
        bill_id = await pg.evaluate("async () => 1")
        await pg.goto(URL.replace('?app=admin', '?app=admin&open=bill:9001'))
        await pg.wait_for_selector('.auth-card, .hero-card')
        if await pg.locator('.auth-card').count():
            await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
            await pg.locator('.auth-btn', has_text='Log in').click()
        await pg.wait_for_timeout(1500)
        check('Tapping a notification opens that bill', await pg.locator('.sheet .receipt').count() == 1)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
