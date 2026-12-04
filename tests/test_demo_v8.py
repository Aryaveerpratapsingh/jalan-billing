"""Click-through test of v8: Home insights, customize, activity, search, bill and customer pages, appearance, target setting."""
import asyncio, re
from playwright.async_api import async_playwright

URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(name, ok, detail=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -> ' + str(detail)[:300]) if detail and not ok else ''))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click()
        await pg.wait_for_selector('.hero-card'); await pg.wait_for_timeout(900)

        check('No "down 100%" noise when nothing sold yet today', await pg.locator('.hero-card .chg').count() == 0)
        y = await pg.evaluate("() => { const d = new Date(Date.now() - 864e5); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); }")
        await pg.locator('.date-chip input').fill(y); await pg.wait_for_timeout(900)
        hero = await pg.locator('.hero-card').inner_text()
        check('Past day shows comparison chips', await pg.locator('.hero-card .chg').count() >= 1 and 'vs' in hero, hero)
        await pg.locator('.date-chip input').fill(await pg.evaluate("() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })")); await pg.wait_for_timeout(700)
        check('Target card shows ring and pace (demo target set)', await pg.locator('.ring').count() == 1 and await pg.locator('.pace').count() == 1)
        check('30-day trend drawn', await pg.locator('svg.trend path').count() == 2)
        check('Product mix shown', await pg.locator('.mix-row').count() >= 2)
        check('Latest activity card has rows', await pg.locator('[data-card="activity"] .act-row').count() >= 1)
        await pg.screenshot(path='/tmp/shots/v8_home.png', full_page=True)

        # customize: hide trend, move target to top
        order0 = await pg.locator('.home-card').evaluate_all('els => els.map(e => e.dataset.card)')
        await pg.locator('[aria-label="Customize Home"]').click(); await pg.wait_for_selector('.cz-row')
        await pg.locator('.cz-row', has_text='30-day trend').locator('.switch').click()
        await pg.locator('.cz-row', has_text='Monthly target').locator('[aria-label="Move up"]').click()
        await pg.locator('.sheet-foot .btn', has_text='Save').click(); await pg.wait_for_timeout(500)
        order1 = await pg.locator('.home-card').evaluate_all('els => els.map(e => e.dataset.card)')
        check('Customize hides a card', 'trend' in order0 and 'trend' not in order1, (order0, order1))
        check('Customize moves a card', order1[0] == 'target', order1)

        # activity see all
        await pg.locator('.link-btn', has_text='See all').click(); await pg.wait_for_selector('.sheet .act-row')
        n = await pg.locator('.sheet .act-row').count()
        check('Activity sheet lists rows', n >= 5, n)
        await pg.locator('.sheet .act-row:not([disabled])').first.click(); await pg.wait_for_timeout(700)
        check('Tapping a bill in activity opens it', await pg.locator('.sheet .receipt').count() >= 1)
        await pg.go_back(); await pg.wait_for_timeout(400); await pg.go_back(); await pg.wait_for_timeout(400)
        check('Back closes both sheets', await pg.locator('.sheet').count() == 0, await pg.locator('.sheet').count())

        # search
        await pg.locator('[aria-label="Search"]').first.click(); await pg.wait_for_selector('.search-box input')
        await pg.locator('.search-box input').fill('a'); await pg.wait_for_timeout(500)
        check('Search waits for 2 letters', 'Find anything' in await pg.locator('.sheet').inner_text())
        await pg.locator('.search-box input').fill('JFM'); await pg.wait_for_timeout(700)
        check('Search finds bills', await pg.locator('.search-sec', has_text='Bills').count() == 1)
        await pg.locator('.search-box input').fill('zzzzqq'); await pg.wait_for_timeout(700)
        check('Search shows no-match message', 'No matches' in await pg.locator('.sheet').inner_text())
        cname = await pg.evaluate("() => null")
        await pg.locator('.search-box input').fill('ra'); await pg.wait_for_timeout(700)
        if await pg.locator('.search-sec', has_text='Customers').count() == 0:
            await pg.locator('.search-box input').fill('sh'); await pg.wait_for_timeout(700)
        check('Search finds customers', await pg.locator('.search-sec', has_text='Customers').count() == 1)
        await pg.locator('.search-sec', has_text='Customers').locator('.list-row').first.click()
        await pg.wait_for_selector('.cust-head'); await pg.wait_for_timeout(500)
        cs = await pg.locator('.sheet').last.inner_text()
        check('Customer page: totals, months, recent bills', all(x in cs for x in ['Total bought', 'Last 6 months', 'Recent bills']), cs[:300])
        if await pg.locator('.cust-actions').count():
            tel = await pg.locator('.cust-actions a').nth(0).get_attribute('href'); wa = await pg.locator('.cust-actions a').nth(1).get_attribute('href')
            check('Call and WhatsApp links are right', tel.startswith('tel:+91') and wa.startswith('https://wa.me/91'), (tel, wa))
        else:
            check('Customer without phone shows note', 'No phone saved' in cs)
        await pg.screenshot(path='/tmp/shots/v8_customer.png')
        await pg.go_back(); await pg.wait_for_timeout(300); await pg.go_back(); await pg.wait_for_timeout(400)

        # reports customer link
        await pg.locator('.nav-item', has_text='Reports').click(); await pg.wait_for_timeout(900)
        await pg.locator('.fam-chip').nth(1).click(); await pg.wait_for_timeout(800)
        await pg.locator('.rep-head', has_text='Top customers').click(); await pg.wait_for_timeout(300)
        links = pg.locator('tr.tap')
        check('Reports customer rows are tappable', await links.count() >= 1, await links.count())
        if await links.count():
            await links.first.click(); await pg.wait_for_timeout(700)
            check('Report row opens the customer page', await pg.locator('.cust-head').count() == 1)
            await pg.go_back(); await pg.wait_for_timeout(400)

        # appearance + target setting
        await pg.locator('.avatar-btn').click(); await pg.wait_for_selector('.theme-seg')
        check('Appearance has System / Light / Dark', (await pg.locator('.theme-seg .seg-btn').all_inner_texts()) == ['System', 'Light', 'Dark'])
        await pg.locator('.seg-btn', has_text='Dark').click(); await pg.wait_for_timeout(300)
        dark = await pg.evaluate('document.documentElement.dataset.theme')
        await pg.go_back(); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/shots/v8_home_dark.png')
        check('Dark appearance applies', dark == 'dark')
        await pg.locator('.nav-item', has_text='Manage').click()
        await pg.locator('.menu-row', has_text='Settings').click(); await pg.wait_for_timeout(500)
        check('Settings has monthly target', 'Monthly sales target' in await pg.locator('.app').inner_text())

        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f"\n{sum(ok for _, ok in R)}/{len(R)} passed")

asyncio.run(main())
