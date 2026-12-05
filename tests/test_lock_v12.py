"""v12: fingerprint / face lock with Chrome's virtual authenticator (pretend fingerprint reader)."""
import asyncio, subprocess, time
from playwright.async_api import async_playwright
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))

async def main():
    srv = subprocess.Popen(['python3', '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd='/home/claude/jalan-billing/dist-demo', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7']); pg = await ctx.new_page()
            errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
            cdp = await ctx.new_cdp_session(pg)
            await cdp.send('WebAuthn.enable')
            auth = await cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True, 'hasUserVerification': True, 'isUserVerified': True, 'automaticPresenceSimulation': True}})
            await pg.goto('http://localhost:8765/index.html?app=admin'); await pg.wait_for_selector('.auth-card')
            await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
            await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
            await pg.locator('.avatar-btn').tap(); await pg.locator('.menu-row', has_text='App lock').tap(); await pg.wait_for_selector('.fpage')
            await pg.locator('.btn.big', has_text='Lock with fingerprint').tap(); await pg.wait_for_timeout(1200)
            txt = await pg.locator('.fpage').inner_text()
            check('Fingerprint lock switches on', 'Locked with fingerprint' in txt and 'When to lock' in txt, txt[:300])
            await pg.locator('.radio-row', has_text='Every time').locator('input').check()
            await pg.locator('.fpage-head [aria-label="Back"]').tap(); await pg.wait_for_timeout(300)
            # put the app away and bring it back
            await pg.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'));
                                       Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }""")
            await pg.wait_for_selector('.lockscreen'); 
            check('Coming back to the app shows the lock screen', await pg.locator('.lockscreen').count() == 1)
            await pg.wait_for_timeout(1500)
            check('Fingerprint unlocks it', await pg.locator('.lockscreen').count() == 0 and await pg.locator('.hero-card').count() == 1)
            # wrong finger: make the reader say "not verified"
            await cdp.send('WebAuthn.setUserVerified', {'authenticatorId': auth['authenticatorId'], 'isUserVerified': False})
            await pg.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'));
                                       Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }""")
            await pg.wait_for_selector('.lockscreen'); await pg.wait_for_timeout(2500)
            check('Wrong finger keeps it locked', await pg.locator('.lockscreen').count() == 1)
            await pg.screenshot(path='/tmp/shots/v12_lock.png')
            await pg.locator('.lock-pass').tap(); await pg.wait_for_timeout(800)
            check('"Use password instead" logs out to the login screen', await pg.locator('.auth-card').count() == 1 and await pg.locator('.lockscreen').count() == 0)
            check('No page errors', not errors, errors[:3])
            await b.close()
    finally:
        srv.terminate()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
