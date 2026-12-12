"""Click-through test of v5: new login look, username login, create account, approval, roles, my account."""
import asyncio
from playwright.async_api import async_playwright

URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(name, ok, detail=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -> ' + str(detail)[:300]) if detail and not ok else ''))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1280, 'height': 860})
        pg = await ctx.new_page()
        errors = []
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_selector('.auth-card')
        await pg.wait_for_timeout(900)
        txt = await pg.locator('.auth').inner_text()
        check('login screen: logo, welcome, version number', await pg.locator('.auth-logo').count() == 1 and 'Welcome' in txt and __import__('re').search(r'\d+\.\d+\.\d+', txt), txt[:200])
        check('login asks for username (not email)', 'Username / उपयोगकर्ता नाम' in txt and 'Email / ईमेल' not in txt)
        await pg.screenshot(path='/tmp/shots/v5_login_light.png')

        async def login(u, pw):
            await pg.locator('.af input').nth(0).fill(u)
            await pg.locator('.af input').nth(1).fill(pw)
            await pg.locator('.auth-btn', has_text='Log in').click()
            await pg.wait_for_timeout(600)

        await login('titu', 'wrongpass')
        check('wrong password -> clear message', 'Wrong username or password' in await pg.locator('.auth-error').inner_text())

        # forgot password
        await pg.locator('.auth-link', has_text='Forgot password').click()
        await pg.locator('.af input').first.fill('counter')
        await pg.locator('.auth-btn', has_text='Send reset link').click()
        await pg.wait_for_selector('.auth-done')
        check('forgot password shows masked email', 'co••••@example.com' in await pg.locator('.auth-done').inner_text())
        await pg.locator('.auth-link', has_text='Back to log in').click()

        # create account
        await pg.locator('.auth-btn.ghost', has_text='Create account').click()
        await pg.wait_for_timeout(400)
        ins = pg.locator('.af input')
        vals = ['Sunil Kumar', 'Sunil.K', 'sunil@example.com', '9876543210', 'sunil123', 'sunil123', '111111']
        for i, v in enumerate(vals): await ins.nth(i).fill(v)
        check('username forced to small letters', await ins.nth(1).input_value() == 'sunil.k')
        await pg.locator('.auth-btn', has_text='Create account').click()
        await pg.wait_for_timeout(500)
        check('wrong shop code refused', 'Wrong shop code' in await pg.locator('.auth-error').inner_text())
        await ins.nth(6).fill('482913')
        await pg.locator('.auth-btn', has_text='Create account').click()
        await pg.wait_for_selector('.auth-done')
        check('account created, waits for approval', 'owner must approve' in await pg.locator('.auth-done').inner_text())
        await pg.screenshot(path='/tmp/shots/v5_signup_done.png')
        await pg.locator('.auth-link', has_text='Back to log in').click()

        await login('sunil.k', 'sunil123')
        check('new account cannot log in before approval', "waiting for the owner" in await pg.locator('.auth-error').inner_text())

        # owner approves and makes a custom role
        await login('titu', 'demo1234')
        await pg.wait_for_selector('.topbar')
        check('welcome toast after login', await pg.locator('.hello-toast').count() == 1)
        tabs = await pg.locator('.tab .tab-full').all_inner_texts()
        check('owner sees Manage tab', any('Manage' in x for x in tabs), tabs)
        await pg.screenshot(path='/tmp/shots/v5_first_screen.png')
        await pg.locator('.tab', has_text='Manage').click()
        await pg.locator('.fam-chip', has_text='Users & roles').click()
        await pg.wait_for_selector('.big-code')
        users_txt = await pg.locator('.content').inner_text()
        check('users screen: shop code, waiting list with Sunil and Ramesh', '482913' in users_txt and 'Sunil Kumar' in users_txt and 'Ramesh' in users_txt)
        # new role "Helper": bills only
        await pg.locator('button', has_text='New role').click()
        ed = pg.locator('.role-editor')
        await ed.locator('input').nth(0).fill('Helper')
        await ed.locator('input').nth(1).fill('सहायक')
        await ed.locator('.perm-check', has_text='Make bills').locator('input').check()
        await ed.locator('.perm-check', has_text='See bills').locator('input').check()
        await ed.locator('button', has_text='Save').click()
        await pg.wait_for_timeout(500)
        check('new role Helper listed', 'Helper / सहायक' in await pg.locator('.content').inner_text())
        row = pg.locator('.user-item.pending', has_text='Sunil Kumar')
        await row.locator('select').select_option('helper')
        await row.locator('button', has_text='Approve').click()
        await pg.wait_for_timeout(500)
        check('Sunil approved', await pg.locator('.user-item.pending', has_text='Sunil Kumar').count() == 0)
        await pg.locator('.user-item.tap', has_text='Titu (demo)').click()
        await pg.wait_for_selector('.role-select')
        check("owner can't change own role (locked)", await pg.locator('.role-select').is_disabled())
        await pg.locator('.modal button', has_text='Close').click()
        await pg.screenshot(path='/tmp/shots/v5_users.png', full_page=True)

        # my account
        await pg.locator('.who-btn').click()
        acct = await pg.locator('.modal').inner_text()
        check('my account shows username and role', '@titu' in acct and 'Admin (full control) / एडमिन (पूर्ण नियंत्रण)' in acct, acct[:200])
        await pg.locator('.modal button', has_text='Close').click()

        # Sunil logs in: only New Bill + Bills
        await pg.locator('button', has_text='Log out').click()
        await pg.wait_for_selector('.auth-card')
        await login('sunil.k', 'sunil123')
        await pg.wait_for_selector('.topbar')
        tabs = [x.split(' / ')[0] for x in await pg.locator('.tab .tab-full').all_inner_texts()]
        check('Helper sees only New Bill and Bills', tabs == ['New Bill', 'Bills'], tabs)
        check('header shows role Helper', 'Helper / सहायक' in await pg.locator('.topbar').inner_text())

        # counter staff: no Manage
        await pg.locator('button', has_text='Log out').click()
        await pg.wait_for_selector('.auth-card')
        await login('counter', 'demo1234')
        await pg.wait_for_selector('.topbar')
        tabs = [x.split(' / ')[0] for x in await pg.locator('.tab .tab-full').all_inner_texts()]
        check('counter staff: 6 counter tabs (with Expenses, no Salesman), no Manage', 'Manage' not in tabs and len(tabs) == 6, tabs)

        # dark login + phone size
        await pg.locator('button', has_text='Log out').click()
        await pg.wait_for_selector('.auth-card')
        await pg.locator('.auth-actions button', has_text='Dark').click()
        await pg.wait_for_timeout(700)
        await pg.screenshot(path='/tmp/shots/v5_login_dark.png')
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.wait_for_timeout(500)
        await pg.screenshot(path='/tmp/shots/v5_login_phone.png')
        ov = await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
        check('phone width: nothing spills sideways', ov)
        check('no console errors', not errors, errors[:3])
        await b.close()
    print(f"\n{sum(ok for _, ok in R)}/{len(R)} passed")

asyncio.run(main())
