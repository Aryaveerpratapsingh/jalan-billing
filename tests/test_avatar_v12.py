"""v12: profile photo — pick, shrink to a square, show in Profile and the top bar, remove."""
import asyncio
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7']); pg = await ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        await pg.locator('.avatar-btn').tap(); await pg.wait_for_selector('.avatar-edit')
        await pg.locator('input[aria-label="Profile photo file"]').set_input_files('/tmp/test_photo.jpg'); await pg.wait_for_timeout(1200)
        dims = await pg.evaluate("() => { const i = document.querySelector('.profile-head .has-photo img'); return i ? [i.naturalWidth, i.naturalHeight] : null; }")
        check('Photo shows in Profile, shrunk to a 256×256 square', dims == [256, 256], dims)
        check('Photo shows in the top bar too', await pg.locator('.avatar-btn .has-photo img').count() == 1)
        await pg.screenshot(path='/tmp/shots/v12_avatar.png')
        await pg.locator('.link-btn', has_text='Remove photo').tap(); await pg.wait_for_timeout(800)
        check('Remove photo goes back to the letter', await pg.locator('.avatar-btn .has-photo').count() == 0 and (await pg.locator('.avatar-btn').inner_text()).strip() == 'T')
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
