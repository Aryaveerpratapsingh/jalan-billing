"""Click-through test of v6: POS app (machine pairing, counter tabs) and Admin app (home, reports, POS machines)."""
import asyncio
from playwright.async_api import async_playwright

BASE = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(name, ok, detail=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -> ' + str(detail)[:300]) if detail and not ok else ''))

async def login(pg, u, pw='demo1234'):
    await pg.locator('.af input').nth(0).fill(u)
    await pg.locator('.af input').nth(1).fill(pw)
    await pg.locator('.auth-btn', has_text='Log in').click()
    await pg.wait_for_timeout(700)

async def tabs(pg):
    return [x.split(' / ')[0] for x in await pg.locator('.tab .tab-full').all_inner_texts()]

async def logout(pg):
    lo = pg.get_by_role('button', name='Log out / लॉग आउट')
    if await lo.first.is_visible(): await lo.first.click()
    else:
        await pg.locator('.who-btn').click(); await pg.locator('.modal button', has_text='Log out').click()
    await pg.wait_for_selector('.auth-card')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        errors = []
        # ---------------- POS ----------------
        ctx = await b.new_context(viewport={'width': 1280, 'height': 860})
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(BASE + '?app=pos')
        await pg.wait_for_selector('.auth-card'); await pg.wait_for_timeout(500)
        txt = await pg.locator('.auth-card').inner_text()
        check('POS: new machine opens on the approval screen, not login', 'Approve this counter machine' in txt and await pg.locator('.af input').count() == 1, txt[:200])
        check('POS: card says Jalan POS', 'Jalan POS' in txt)
        await pg.locator('.af input').first.fill('Upper Bazar counter 1')
        await pg.locator('.auth-btn', has_text='Ask for approval').click()
        await pg.wait_for_selector('.pair-code')
        code = await pg.locator('.pair-code').inner_text()
        check('POS: shows a 6-digit pairing code', code.replace(' ', '').isdigit() and len(code.replace(' ', '')) == 6, code)
        await pg.screenshot(path='/tmp/shots/v6_pos_pairing.png')
        await pg.locator('button', has_text='Approve (demo').click()
        await pg.wait_for_selector('.af input >> nth=1', timeout=8000)
        check('POS: after approval the login screen opens', 'Welcome' in await pg.locator('.auth-card').inner_text())
        await login(pg, 'counter')
        await pg.wait_for_selector('.topbar')
        tb = await tabs(pg)
        check('POS: counter staff gets the 7 counter tabs only', tb == ['New Bill', 'Bills', 'Credit', 'Salesman', 'Stock', 'Expenses', 'Close Day'], tb)
        check('POS: header says Jalan POS', 'Jalan POS' in await pg.locator('.topbar').inner_text())
        await logout(pg)
        await login(pg, 'titu')
        await pg.wait_for_selector('.topbar')
        tb = await tabs(pg)
        check('POS: admin on the counter also gets counter tabs only (no Manage/Reports)', 'Manage' not in tb and 'Reports' not in tb and 'New Bill' in tb, tb)
        await ctx.close()

        # ---------------- Admin ----------------
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900})
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(BASE + '?app=admin')
        await pg.wait_for_selector('.auth-card'); await pg.wait_for_timeout(400)
        txt = await pg.locator('.auth-card').inner_text()
        check('Admin: login card says Jalan App', 'Jalan App' in txt)
        await login(pg, 'counter')
        err = await pg.locator('.auth-error').inner_text() if await pg.locator('.auth-error').count() else ''
        check('Admin: counter staff refused on the phone app', "only on the shop's counter POS" in err, err)
        await login(pg, 'titu')
        await pg.wait_for_selector('.appbar')
        tb = [x.strip() for x in await pg.locator('.nav-item .nav-label').all_inner_texts()]
        check('Admin: tabs are Home, Bills, Reports, Credit, Stock, Activity, Manage (no New Bill)', tb == ['Home', 'Bills', 'Reports', 'Credit', 'Stock', 'Activity', 'Manage'], tb)
        await pg.wait_for_selector('.hero-card')
        home = await pg.locator('.home').inner_text()
        check('Home: today\'s sales, 30-day trend, needs-attention list', "Today's sales" in home and await pg.locator('svg.trend').count() == 1 and 'accounts waiting for approval' in home, home[:300])
        await pg.wait_for_timeout(900)
        await pg.screenshot(path='/tmp/shots/v6_home.png', full_page=True)
        await pg.locator('.todo-row', has_text='accounts waiting').click()
        await pg.wait_for_timeout(400)
        check('Home: tapping a to-do opens Manage', 'on' in (await pg.locator('.nav-item', has_text='Manage').get_attribute('class')))

        # reports
        await pg.locator('.nav-item', has_text='Reports').click()
        await pg.wait_for_selector('.date-range')
        await pg.locator('.date-range input').nth(0).fill('2026-01-01')
        await pg.locator('.date-range button').click()
        await pg.wait_for_timeout(700)
        rep = await pg.locator('.reports').inner_text()
        check('Reports: totals for a date range', 'Total sales' in rep and 'Day by day' in rep and 'By product' in rep, rep[:300])
        await pg.locator('.rep-head', has_text='By product').click()
        rows = await pg.locator('.rep-table tr').count()
        check('Reports: product table opens with rows', rows > 1, rows)
        await pg.screenshot(path='/tmp/shots/v6_reports.png', full_page=True)

        # manage: POS machines + role where
        await pg.locator('.nav-item', has_text='Manage').click()
        rows = await pg.locator('.manage-menu .menu-row').all_inner_texts()
        check('Manage has POS machines section', any('POS machines' in r for r in rows), rows)
        await pg.locator('.menu-row', has_text='POS machines').click()
        await pg.wait_for_timeout(400)
        check('POS machines: empty list explains how to add one', 'Open /pos on the counter machine' in await pg.locator('.content').inner_text())
        await pg.locator('.subpage-head .icon-btn').click()
        await pg.locator('.menu-row', has_text='Users & roles').click()
        await pg.wait_for_selector('.role-card')
        roles_txt = await pg.locator('.content').inner_text()
        check('Roles show where each can log in (Counter staff = POS only)', 'Counter POS only' in roles_txt)
        await pg.locator('button', has_text='New role').click()
        ed = pg.locator('.role-editor')
        await ed.locator('input').nth(0).fill('Accountant')
        await ed.locator('.seg-btn', has_text='Phone (Admin app) only').click()
        await ed.locator('.perm-check', has_text='Home & reports').locator('input').check()
        await ed.locator('button', has_text='Save').click()
        await pg.wait_for_timeout(500)
        card = await pg.locator('.role-card', has_text='Accountant').inner_text()
        check('New role saved as phone-only', 'Phone (Admin app) only' in card, card)

        # phone width: bottom tab bar
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.locator('.nav-item', has_text='Home').click()
        await pg.wait_for_timeout(900)
        box = await pg.locator('.navbar').bounding_box()
        check('Phone: Admin tabs sit at the bottom', box and box['y'] > 700, box)
        await pg.screenshot(path='/tmp/shots/v6_home_phone.png')
        check('no page errors', not errors, errors[:3])
        await b.close()
    print(f"\n{sum(ok for _, ok in R)}/{len(R)} passed")

asyncio.run(main())
