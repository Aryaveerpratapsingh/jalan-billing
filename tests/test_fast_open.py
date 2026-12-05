"""Opening speed: second open with a very slow / no internet must show the app at once (saved copy + saved login)."""
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))

async def main():
    srv = subprocess.Popen(['python3', '-m', 'http.server', '8766', '--bind', '127.0.0.1'], cwd='/home/claude/jalan-billing/dist', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7'], service_workers='allow'); pg = await ctx.new_page()
            base = 'http://localhost:8766/'
            # first open: lets the app save itself on the phone
            await pg.goto(base); await pg.wait_for_timeout(4000)
            await pg.reload(); await pg.wait_for_timeout(2000)
            sw = await pg.evaluate("async () => !!(await navigator.serviceWorker.getRegistration())")
            check('App saves itself on the phone after the first open', sw)
            # pretend we logged in before (saved login + saved profile), like a real phone
            uid = '11111111-1111-1111-1111-111111111111'
            sess = {'access_token': 'x', 'refresh_token': 'y', 'expires_at': int(time.time()) - 60, 'token_type': 'bearer', 'user': {'id': uid, 'email': 't@x'}}
            prof = {'userId': uid, 'p': {'id': uid, 'full_name': 'Titu', 'username': 'titu', 'role': 'owner', 'active': True, 'permissions': ['reports', 'alerts', 'rates', 'users', 'settings', 'devices', 'bills_view', 'credit', 'stock_in'], 'app_access': 'both', 'prefs': {}}}
            await pg.evaluate("([s, pr]) => { localStorage.setItem('sb-mjqhvmmrynvhrxfponua-auth-token', JSON.stringify(s)); localStorage.setItem('jfm_profile_v1', JSON.stringify(pr)); }", [sess, prof])
            keys = await pg.evaluate("() => Object.keys(localStorage)")
            # very slow internet: every request to the internet takes 20 s
            async def slow(route):
                await asyncio.sleep(20); await route.continue_()
            await ctx.route('https://**', slow)
            await ctx.route(lambda u: u.startswith('http://localhost:8766/') and ('/assets/' not in u), slow)
            t0 = time.time()
            await pg.goto(base, wait_until='domcontentloaded')
            await pg.wait_for_selector('.appbar, .admin-shell, .nav-item, .hero-card, .skel-wrap', timeout=15000)
            secs = time.time() - t0
            check(f'Second open with very slow internet shows the app in under 3 s (took {secs:.1f}s)', secs < 3, keys)
            await b.close()
    finally:
        srv.terminate()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
