import asyncio
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome')
    pg=await (await b.new_context(viewport={'width':1366,'height':768})).new_page()
    await pg.goto('file:///home/claude/jalan-billing/dist-demo/index.html'); await pg.wait_for_selector('.auth-card')
    await pg.locator('.af input').nth(0).fill('counter'); await pg.locator('.af input').nth(1).fill('demo1234')
    await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(1500)
    await pg.locator('.tab', has_text='New').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('.pack[aria-label="Besan 10 kg"]').click(); await pg.wait_for_timeout(300)
    await pg.locator('.qty-modal .bag-btn').first.click(); await pg.wait_for_timeout(200)
    print('popup:', await pg.locator('.qty-amt').inner_text())
    await pg.screenshot(path='/tmp/qa/bag_popup.png')
    await pg.locator('.qty-add').click(); await pg.wait_for_timeout(400)
    print('line:', (await pg.locator('.line').first.inner_text()).replace('\n',' | '))
    await pg.locator('.line .bag-btn').click(); await pg.wait_for_timeout(300)
    print('after +1 bag:', (await pg.locator('.line').first.inner_text()).replace('\n',' | '))
    await pg.screenshot(path='/tmp/qa/bag_cart.png')
asyncio.run(main())
