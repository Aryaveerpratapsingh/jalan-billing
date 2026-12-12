"""v15 (phone app): owner corrects a wrong stock figure with a reason; Activity tab lists everything with
person / type filters; pull down refreshes any screen (not only Home)."""
import asyncio, os, re
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
num = lambda s: float(re.sub(r'[^0-9.\-]', '', s) or 0)
async def pull(pg):
    await pg.evaluate("""() => new Promise((res) => {
      const t = (y) => new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y });
      window.scrollTo(0, 0);
      window.dispatchEvent(new TouchEvent('touchstart', { touches: [t(100)] }));
      let y = 100; const step = () => { y += 30; window.dispatchEvent(new TouchEvent('touchmove', { touches: [t(y)] }));
        if (y < 280) requestAnimationFrame(step); else setTimeout(() => { window.dispatchEvent(new TouchEvent('touchend', { touches: [] })); res(); }, 50); };
      requestAnimationFrame(step); })""")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        nav = await pg.locator('.navbar .nav-item').all_inner_texts()
        check('Phone menu has Activity', any('Activity' in x for x in nav), nav)

        await pg.locator('.navbar .nav-item', has_text='Stock').click(); await pg.wait_for_timeout(700)
        fix = pg.locator('.stock-fix').first
        check('Owner sees ✎ correct buttons on stock', await pg.locator('.stock-fix').count() > 0)
        row = pg.locator('.stock-table tr').filter(has=pg.locator('.stock-fix')).first
        before = num((await row.locator('td.num').inner_text()).replace('✎', ''))
        await fix.click(); await pg.wait_for_selector('.sheet')
        save = pg.locator('.correct-save')
        check('Save off until qty + reason given', await save.is_disabled())
        await pg.locator('.correct-qty').fill(str(before - 30))
        check('Shows the difference that will be taken off', '-30' in (await pg.locator('.correct-diff').inner_text()).replace('−', '-'), await pg.locator('.correct-diff').inner_text())
        await pg.locator('.correct-reasons [data-reason="OTHER"]').click()
        check('"Other" needs a note', await save.is_disabled())
        await pg.locator('.correct-reasons [data-reason="WRONG_ENTRY"]').click()
        await pg.locator('.correct-note').fill('typed 1300, should be 1000')
        await save.click(); await pg.wait_for_timeout(900)
        after = num((await row.locator('td.num').inner_text()).replace('✎', ''))
        check('Stock updated by -30', round(before - after, 3) == 30, (before, after))
        check('Success message shows the change', await pg.locator('.success', has_text='Stock corrected').count() == 1)

        await pull(pg); await pg.wait_for_timeout(900)
        check('Pull down refreshes the Stock screen (message cleared, list reloaded)', await pg.locator('.success', has_text='Stock corrected').count() == 0 and await pg.locator('.stock-table tr').count() > 0)

        await pg.locator('.navbar .nav-item', has_text='Activity').click(); await pg.wait_for_timeout(900)
        check('Activity lists rows', await pg.locator('.activity-screen .act-row').count() > 0)
        check('Correction shows in Activity with reason', await pg.locator('.act-row', has_text='Stock corrected').filter(has_text='Wrong entry earlier').count() >= 1)
        await pg.locator('.act-groups .chip', has_text='Stock').click(); await pg.wait_for_timeout(700)
        kinds = set(x.lower() for x in await pg.locator('.activity-screen .act-kind').all_inner_texts())
        check('Stock filter shows only stock kinds', kinds and kinds <= {'stock in', 'damage', 'stock corrected'}, kinds)
        await pg.locator('.act-groups .chip', has_text='All').click(); await pg.wait_for_timeout(600)
        sel = pg.locator('.act-who select')
        opts = await sel.locator('option').all_inner_texts()
        check('Person filter lists people', len(opts) >= 3, opts)
        await sel.select_option(label=[o for o in opts if o.startswith('Titu')][0]); await pg.wait_for_timeout(700)
        actors = await pg.locator('.activity-screen .act-detail').all_inner_texts()
        check('Person filter: only Titu\'s actions', actors and all('Titu' in a for a in actors), actors[:5])
        n1 = await pg.locator('.activity-screen .act-row').count()
        await pull(pg); await pg.wait_for_timeout(900)
        check('Pull down works on Activity too', await pg.locator('.activity-screen .act-row').count() >= 1, n1)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
