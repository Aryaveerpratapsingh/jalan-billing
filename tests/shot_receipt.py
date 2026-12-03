import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jfm-billing/app/dist-demo/index.html'
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for name, w, h in [('desk',1366,900),('phone',390,1400)]:
            ctx = await b.new_context(viewport={'width':w,'height':h})
            pg = await ctx.new_page()
            await pg.goto(URL)
            await pg.get_by_role('button', name='Counter Staff').click()
            await pg.wait_for_selector('.prod')
            prods = pg.locator('.prod >> visible=true')
            await prods.nth(0).click(); await prods.nth(3).click(); await prods.nth(3).click()
            await pg.screenshot(path=f'shots/r_{name}_cart.png', full_page=True)
            await pg.get_by_role('button', name='Save Bill').click()
            await pg.wait_for_selector('.receipt')
            await pg.screenshot(path=f'shots/r_{name}_receipt.png', full_page=True)
            await pg.get_by_role('button', name='Bills / बिल').first.click()
            await pg.wait_for_selector('.bill-row >> visible=true')
            await pg.locator('.bill-row >> visible=true').first.click()
            await pg.wait_for_selector('.receipt >> visible=true')
            await pg.screenshot(path=f'shots/r_{name}_detail.png', full_page=True)
            await ctx.close()
        await b.close()
asyncio.run(run())
