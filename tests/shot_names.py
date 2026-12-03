import asyncio, sys
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jfm-billing/app/dist-demo/index.html'
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for name, w, h, scheme in [('desk_light',1366,768,'light'),('desk_dark',1366,768,'dark'),('phone_dark',390,844,'dark')]:
            ctx = await b.new_context(viewport={'width':w,'height':h}, color_scheme=scheme)
            pg = await ctx.new_page()
            await pg.goto(URL)
            await pg.get_by_role('button', name='Counter Staff').click()
            await pg.wait_for_selector('.prod')
            await pg.screenshot(path=f'shots/names_{name}.png')
            col = await pg.eval_on_selector('.prod-name', 'e => getComputedStyle(e).color + " on " + getComputedStyle(e.closest("button")).backgroundColor')
            print(name, col)
            await ctx.close()
        await b.close()
asyncio.run(run())
