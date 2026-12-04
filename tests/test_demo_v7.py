"""Click-through test of v7: Jalan App phone polish (English only, profile sheet, log-out confirm, back button, Manage menu)."""
import asyncio, re
from playwright.async_api import async_playwright

URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(name, ok, detail=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -> ' + str(detail)[:300]) if detail and not ok else ''))
DEV = re.compile('[ऀ-ॿ]')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_selector('.auth-card'); await pg.wait_for_timeout(500)
        card = await pg.locator('.auth-card').inner_text()
        check('Login says Jalan App, English only', 'Jalan App' in card and not DEV.search(card), card[:200])
        check('Browser title is Jalan App', (await pg.title()) == 'Jalan App', await pg.title())
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click()
        await pg.wait_for_selector('.appbar'); await pg.wait_for_timeout(800)
        kick = await pg.locator('.appbar-kicker').inner_text()
        check('Top bar greets by name', re.match(r'Good (morning|afternoon|evening), Titu', kick), kick)
        app_txt = await pg.locator('.app').inner_text()
        app_txt = app_txt.split('\n', 2)[-1]  # skip the demo banner
        check('Phone app screens are English only (no Hindi)', not DEV.search(app_txt), DEV.findall(app_txt)[:5])

        # Manage menu → section → back arrow
        await pg.locator('.nav-item', has_text='Manage').click()
        check('Top bar title follows the screen', (await pg.locator('.appbar-title').inner_text()) == 'Manage')
        await pg.locator('.menu-row', has_text='Settings').click()
        await pg.wait_for_selector('.subpage-head')
        check('Section opens as its own page with a back arrow', 'Settings' in await pg.locator('.subpage-head').inner_text())
        await pg.go_back(); await pg.wait_for_timeout(400)
        check('Phone back button returns to the Manage menu', await pg.locator('.manage-menu').count() == 1)
        await pg.go_back(); await pg.wait_for_timeout(400)
        check('Back again goes to Home', 'on' in await pg.locator('.nav-item', has_text='Home').get_attribute('class'))
        await pg.go_back(); await pg.wait_for_timeout(300)
        toast = await pg.locator('.app-toast').inner_text() if await pg.locator('.app-toast').count() else ''
        check('On Home, back shows "press back again to close"', 'Press back again' in toast, toast)

        # Profile sheet
        await pg.locator('.avatar-btn').click()
        await pg.wait_for_selector('.sheet')
        sh = await pg.locator('.sheet').inner_text()
        check('Profile sheet: name, role, account, dark mode, help, log out, version',
              all(x in sh for x in ['Titu (demo)', 'Admin (full control)', 'My account', 'Dark mode', 'Help', 'Log out', 'Version']), sh[:300])
        check('Profile sheet has a close button', await pg.locator('.sheet .icon-btn[aria-label="Close"]').count() == 1)
        await pg.locator('.menu-row', has_text='Dark mode').click(); await pg.wait_for_timeout(300)
        check('Dark mode switch works', (await pg.evaluate('document.documentElement.dataset.theme')) == 'dark')
        await pg.locator('.menu-row', has_text='Dark mode').click(); await pg.wait_for_timeout(200)
        await pg.go_back(); await pg.wait_for_timeout(400)
        check('Back button closes the sheet', await pg.locator('.sheet').count() == 0)

        # Users: tap a person → sheet; own role locked
        await pg.locator('.nav-item', has_text='Manage').click()
        await pg.locator('.menu-row', has_text='Users & roles').click()
        await pg.wait_for_selector('.user-item')
        await pg.locator('.user-item.tap', has_text='Counter staff (demo)').click()
        await pg.wait_for_selector('.sheet .role-select')
        pst = await pg.locator('.sheet').inner_text()
        check('Person sheet: role, details, password, turn off', all(x.lower() in pst.lower() for x in ['Role', 'Details', 'Set password', 'Turn off']), pst[:300])
        await pg.locator('.sheet .icon-btn[aria-label="Close"]').click(); await pg.wait_for_timeout(400)
        await pg.locator('.user-item.tap', has_text='Titu (demo)').click()
        await pg.wait_for_selector('.sheet .role-select')
        check('Own account: role locked, explanation shown', await pg.locator('.sheet .role-select').is_disabled() and 'This is you' in await pg.locator('.sheet').inner_text())
        await pg.locator('.sheet .icon-btn[aria-label="Close"]').click(); await pg.wait_for_timeout(400)
        await pg.screenshot(path='/tmp/shots/v7_users.png')

        # Log out with confirmation
        await pg.locator('.avatar-btn').click(); await pg.wait_for_selector('.sheet')
        await pg.locator('.menu-row.danger').click(); await pg.wait_for_timeout(400)
        check('Log out asks for confirmation', 'Log out?' in await pg.locator('.sheet >> nth=1').inner_text())
        await pg.locator('.sheet >> nth=1').locator('button', has_text='Cancel').click(); await pg.wait_for_timeout(400)
        check('Cancel keeps you logged in', await pg.locator('.appbar').count() == 1)
        await pg.locator('.menu-row.danger').click(); await pg.wait_for_timeout(400)
        await pg.locator('.sheet >> nth=1').locator('button.danger', has_text='Log out').click()
        await pg.wait_for_selector('.auth-card'); await pg.wait_for_timeout(400)
        check('After log out: login screen says you were logged out safely', 'logged out safely' in await pg.locator('.auth-card').inner_text())
        check('no page errors', not errors, errors[:3])
        await b.close()
    print(f"\n{sum(ok for _, ok in R)}/{len(R)} passed")

asyncio.run(main())
