"""v12: share a bill and the daily report as a picture."""
import asyncio, base64
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
STUB = """
window.__shared = [];
navigator.canShare = (d) => !!(d && d.files);
navigator.share = async (d) => { const f = d.files[0]; const b = await f.arrayBuffer();
  let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  window.__shared.push({ name: f.name, type: f.type, size: f.size, text: d.text, data: btoa(s) }); };
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7']); await ctx.add_init_script(STUB); pg = await ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        # yesterday has sales in the demo
        y = await pg.evaluate("() => new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })")
        await pg.locator('.date-chip input').fill(y); await pg.wait_for_timeout(900)
        await pg.locator('[aria-label="Share report"]').tap(); await pg.wait_for_timeout(2500)
        sh = await pg.evaluate('window.__shared')
        ok = len(sh) == 1 and sh[0]['type'] == 'image/png' and sh[0]['size'] > 20000
        check('Share report hands a picture (PNG) to the share menu', ok, [(x['name'], x['size']) for x in sh])
        if sh: open('/tmp/shots/v12_report.png', 'wb').write(base64.b64decode(sh[0]['data']))
        check('…with a text summary too', sh and 'Sales ₹' in sh[0]['text'], sh and sh[0]['text'])
        # a bill
        await pg.locator('[aria-label="Search"]').first.tap(); await pg.locator('.search-box input').fill('JFM'); await pg.wait_for_timeout(800)
        await pg.locator('.search-sec', has_text='Bills').locator('.list-row').first.tap(); await pg.wait_for_selector('.receipt')
        await pg.locator('.share-btn').tap(); await pg.wait_for_timeout(2500)
        sh = await pg.evaluate('window.__shared')
        check('Bill Share hands the bill as a picture', len(sh) == 2 and sh[1]['name'].startswith('Bill-JFM') and sh[1]['size'] > 10000, [(x['name'], x['size']) for x in sh])
        if len(sh) > 1: open('/tmp/shots/v12_bill.png', 'wb').write(base64.b64decode(sh[1]['data']))
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(1 for x in R if x)}/{len(R)} passed')
asyncio.run(main())
