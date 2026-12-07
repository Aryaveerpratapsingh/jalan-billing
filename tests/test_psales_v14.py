"""v14: Home -> 'Sales by product' card: every product with kg, Rs and share; Day / Month switch; totals add up."""
import asyncio, re, datetime
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
num = lambda s: float(re.sub(r'[^0-9.]', '', s) or 0)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7']); pg = await ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        card = pg.locator('.psales'); await card.wait_for()
        await pg.wait_for_function("() => { const c = document.querySelector('.psales'); return c && (c.querySelector('.psales-total') || c.querySelector('.psales-empty')); }")
        check('Card is on Home, right after the target card', await pg.locator('.home-card').nth(2).get_attribute('data-card') == 'products')
        check('Today with no sales says so (no error)', await card.locator('.psales-empty').count() + await card.locator('.psales-total').count() == 1)
        # month view
        await card.locator('.psales-seg button').nth(1).tap()
        await pg.wait_for_function("() => { const c = document.querySelector('.psales'); return c && (c.querySelector('.psales-total') || c.querySelector('.psales-empty')) && !c.querySelector('.skel'); }")
        await pg.wait_for_timeout(500)
        sub = await card.locator('.muted.small').first.inner_text()
        check('Month view shows the range from the 1st', re.match(r'^1 \w+ – ', sub) is not None, sub)
        if await card.locator('.psales-total').count():
            if await card.locator('.psales-more').count():
                before = await card.locator('.psales-row').count()
                await card.locator('.psales-more').tap(); await pg.wait_for_timeout(200)
                check('"Show all" opens the full list', before == 8 and await card.locator('.psales-row').count() > 8)
            rows = card.locator('.psales-row'); n = await rows.count()
            amts = [num(await rows.nth(i).locator('.psales-top b').inner_text()) for i in range(n)]
            tot = num(await card.locator('.psales-total b').inner_text())
            check('Month: each product shows kg and %', n > 0 and ' kg' in await rows.first.inner_text() and '%' in await rows.first.inner_text())
            check('Month: all rows add up to the total', abs(sum(amts) - tot) < 1, (sum(amts), tot))
        else:
            check('Month view has no sales and says so', await card.locator('.psales-empty').count() == 1)
        # a past day with sales: walk back up to 10 days
        found = None
        for k in range(1, 11):
            d = (datetime.date.today() - datetime.timedelta(days=k)).isoformat()
            await pg.locator('.date-chip input').fill(d); await pg.wait_for_timeout(250)
            await card.locator('.psales-seg button').nth(0).tap()
            await pg.wait_for_function("() => { const c = document.querySelector('.psales'); return c && (c.querySelector('.psales-total') || c.querySelector('.psales-empty')) && !c.querySelector('.skel'); }")
            await pg.wait_for_timeout(400)
            if await card.locator('.psales-total').count(): found = d; break
        check('A past day with sales shows its products', found is not None)
        if found:
            day_tot = num(await card.locator('.psales-total b').inner_text())
            await card.locator('.psales-seg button').nth(1).tap(); await pg.wait_for_timeout(900)
            mon_tot = num(await card.locator('.psales-total b').inner_text())
            check('That month total >= that day total', mon_tot >= day_tot, (mon_tot, day_tot))
            await pg.screenshot(path='/tmp/shots/v14_psales.png')
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
