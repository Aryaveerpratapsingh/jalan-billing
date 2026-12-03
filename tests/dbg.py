import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jfm-billing/app/dist-demo/index.html'
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width':1366,'height':768})
        pg.on('console', lambda m: print('CONSOLE', m.type, m.text))
        await pg.goto(URL)
        await pg.get_by_role('button', name='Owner / मालिक').click()
        await pg.get_by_role('button', name='Manage / प्रबंधन').click()
        await pg.wait_for_selector('.mrow')
        await pg.get_by_placeholder('Name in English / अंग्रेज़ी में नाम').fill('Wholesale')
        await pg.get_by_placeholder('Name in Hindi / हिन्दी में नाम').fill('थोक')
        print('btn enabled', await pg.get_by_role('button', name='Add customer type / ग्राहक प्रकार जोड़ें').is_enabled())
        await pg.get_by_role('button', name='Add customer type / ग्राहक प्रकार जोड़ें').click()
        await pg.wait_for_timeout(800)
        print('rows', await pg.locator('.mrow').all_inner_texts())
        print('msgs', await pg.locator('.success, .error').all_inner_texts())
        print('inputs', await pg.locator('.madd input').evaluate_all('es => es.map(e => e.value)'))
        await b.close()
asyncio.run(run())
