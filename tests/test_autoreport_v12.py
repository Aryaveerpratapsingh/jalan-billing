"""v12: unexpected errors file a problem report by themselves (max 3, no repeats)."""
import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 390, 'height': 844})
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.evaluate("() => setTimeout(() => { throw new Error('before login should not report'); }, 0)"); await pg.wait_for_timeout(300)
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        for m in ['Boom one', 'Boom one', 'Boom two', 'Boom three', 'Boom four']:
            await pg.evaluate(f"() => setTimeout(() => {{ throw new Error('{m}'); }}, 0)")
            await pg.wait_for_timeout(250)
        await pg.evaluate("() => setTimeout(() => { throw new Error('Failed to fetch'); }, 0)"); await pg.wait_for_timeout(600)
        await pg.locator('.nav-item', has_text='Manage').click(); await pg.locator('.menu-row', has_text='Problems').first.click(); await pg.wait_for_timeout(900)
        txt = await pg.locator('body').inner_text()
        auto = txt.count('[Automatic]')
        check('Errors after login are reported automatically', 'Boom one' in txt and 'Boom two' in txt, txt[-500:])
        check('Same error only once, at most 3 per session', auto == 3 and 'Boom four' not in txt, auto)
        check('Internet blips and errors before login are not reported', 'Failed to fetch' not in txt and 'before login' not in txt)
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
