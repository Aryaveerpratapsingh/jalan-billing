"""Click-through test of v4: theme, help, offline bills, speed-ups, credit, salesman, returns, manage."""
import asyncio, sys
from playwright.async_api import async_playwright

URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
R = []
def check(name, ok, detail=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -> ' + str(detail)[:300]) if detail and not ok else ''))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
        pg = await ctx.new_page()
        errors = []
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        btn = lambda text: pg.locator('button:visible', has_text=text).first
        async def tab(name): await pg.locator('.tab', has_text=name).click(); await pg.wait_for_timeout(400)

        await pg.get_by_role('button', name='Counter Staff / काउंटर स्टाफ').click()
        await pg.wait_for_selector('.pgroup')

        # theme
        await btn('Dark / डार्क').click()
        theme = await pg.evaluate("document.documentElement.dataset.theme")
        bg = await pg.eval_on_selector('.pgroup', 'e => getComputedStyle(e).backgroundColor')
        fg = await pg.eval_on_selector('.pgroup-name', 'e => getComputedStyle(e).color')
        check('dark mode on: dark cards, light product names', theme == 'dark' and bg == 'rgb(27, 28, 43)' and fg == 'rgb(236, 236, 244)', (theme, bg, fg))
        await pg.screenshot(path='/tmp/shots/v4_dark_newbill.png')
        await btn('Light / लाइट').click()
        check('light mode back', await pg.evaluate("document.documentElement.dataset.theme") == 'light')

        # help panel
        await btn('Help / सहायता').click()
        await pg.wait_for_selector('.modal')
        await pg.wait_for_timeout(500)
        check('help shows online', 'Online / ऑनलाइन' in await pg.locator('.modal').inner_text())
        await btn('Close / बंद करें').click()

        # regular customer: usual items, repeat last, free goods, carton, UPI QR
        await pg.fill('#cust-name', 'Sharma Tr')
        await pg.locator('.pick', has_text='Sharma Traders').click()
        await pg.wait_for_selector('.usual-chip')
        check('usual items shown for Sharma Traders', await pg.locator('.usual-chip').count() >= 2)
        await btn('Repeat last bill').click()
        await pg.wait_for_timeout(400)
        names = await pg.locator('.line-name').all_inner_texts()
        check('repeat last bill loads 2 lines', len(names) == 2, names)
        free = await pg.locator('.free-note').all_inner_texts()
        check('scheme shows free packs (20 Besan 1 kg -> 2 free)', any('+2' in f for f in free), free)
        await pg.locator('.line', has_text='Sattu Pro 500 g').locator('button', has_text='carton').click()
        q = await pg.locator('.line', has_text='Sattu Pro 500 g').locator('input.qty').input_value()
        check('+1 carton adds 24', q == '36', q)
        await btn('UPI / यूपीआई').click()
        await pg.wait_for_selector('.upi-qr img')
        check('UPI QR with amount shown', 'Scan to pay' in await pg.locator('.upi-qr').inner_text())
        await btn('Save Bill').click()
        await pg.wait_for_selector('.receipt')
        rc = await pg.locator('.receipt').inner_text()
        check('receipt: free line + billed by', 'FREE / मुफ़्त' in rc and 'Counter staff (demo)' in rc, rc)
        await pg.locator('.panel .row-btns button', has_text='New Bill').click()

        # hold + resume
        await pg.locator('.pack[aria-label="Sooji 500 g"]').click(); await pg.keyboard.press('Enter')
        await btn('Hold').click()
        check('hold clears the bill and shows a held chip', await pg.locator('.line').count() == 0 and await pg.locator('.held-chip').count() == 1)
        await pg.locator('.held-chip button', has_text='▶').click()
        check('resume brings it back', await pg.locator('.line', has_text='Sooji').count() == 1)
        await btn('Clear / साफ़ करें').click() if await pg.locator('.paybar button', has_text='Clear').count() == 0 else await pg.locator('.paybar button', has_text='Clear').click()

        # no internet: bill kept on the machine, provisional receipt, then sent
        await btn('Help / सहायता').click()
        await pg.get_by_label('Demo: switch internet off / डेमो: इंटरनेट बंद करें').check()
        await btn('Close / बंद करें').click()
        await pg.locator('.pack[aria-label="Maida 500 g"]').click(); await pg.keyboard.press('Enter')
        await pg.locator('.pack[aria-label="Maida 500 g"]').click(); await pg.keyboard.press('Enter')
        await pg.locator('.cash-row input').fill('100')
        change = await pg.locator('.change').inner_text()
        check('cash received 100 on 56 + 5% GST = 59 -> give back 41', '41.00' in change, change)
        await btn('Save Bill').click()
        await pg.wait_for_selector('.receipt')
        rc = await pg.locator('.receipt').inner_text()
        warn = await pg.locator('.warn-note:visible').first.inner_text()
        check('offline: bill kept with PROVISIONAL number', 'PROVISIONAL' in rc and 'OFF-' in rc and 'Saved on this machine' in warn, (rc[:200], warn))
        await pg.wait_for_timeout(300)
        check('header shows 1 bill waiting', '1 bills waiting' in await pg.locator('.sync-badge').inner_text())
        await pg.locator('.panel .row-btns button', has_text='New Bill').click()
        check('offline: counter shows No internet and keeps working', 'No internet' in await pg.locator('.warn-note:visible').first.inner_text() and await pg.locator('.pgroup').count() > 0)
        await pg.locator('.sync-badge').click()
        await pg.get_by_label('Demo: switch internet off / डेमो: इंटरनेट बंद करें').uncheck()
        await btn('Send now').click()
        await pg.wait_for_timeout(800)
        check('internet back: waiting bill sent', 'All bills sent' in await pg.locator('.modal').inner_text())
        await btn('Close / बंद करें').click()
        check('badge gone', await pg.locator('.sync-badge').count() == 0)
        await tab('Bills / बिल')
        rows = await pg.locator('.bill-row:visible').all_inner_texts()
        check('bills list has the late-sent bill marked 📴', any('📴' in r for r in rows), rows)

        # credit ledger
        await tab('Credit / उधार')
        await pg.locator('.bill-row:visible', has_text='Sharma Traders').click()
        await pg.wait_for_selector('.stmt')
        await pg.locator('.pay-grid input').first.fill('500')
        await btn('Receive payment').click()
        await pg.wait_for_selector('.success:visible')
        st = await pg.locator('.stmt').inner_text()
        check('credit: payment recorded in statement, ageing shown', 'Payment / भुगतान · Cash / नकद' in st and 'Over 90 days' in await pg.locator('.summary:visible').inner_text(), st[:300])

        # salesman
        await tab('Salesman / सेल्समैन')
        await pg.locator('select:visible').first.select_option(label='Raju (DUMMY)')
        await pg.locator('.load-cell', has_text='Chana Besan').filter(has_text='1 kg').locator('input').fill('10')
        await btn('Give goods').click()
        await pg.wait_for_selector('text=Evening hisab')
        await pg.locator('table:visible input.qty').first.fill('2')
        exp = await pg.locator('.sum-row:visible', has_text='Should bring').inner_text()
        await pg.get_by_label('Cash / नकद').fill('900')
        await btn('Settle hisab').click()
        await pg.wait_for_selector('.success:visible')
        msg = await pg.locator('.success:visible').inner_text()
        check('salesman: 10 out, 2 back -> should bring 960, cash 900 -> short 60', '960.00' in exp and '-60.00' in msg and 'Short' in msg, (exp, msg))

        # damage
        await tab('Stock / स्टॉक')
        await pg.locator('form:visible', has_text='Damaged packs').locator('select').select_option(label='Maida 500 g')
        await pg.locator('form:visible', has_text='Damaged packs').locator('input').first.fill('1')
        await pg.locator('form:visible', has_text='Damaged packs').locator('input').nth(1).fill('torn')
        await btn('Record damage').click()
        await pg.wait_for_selector('text=Damage recorded')
        check('damaged pack recorded', True)

        # close day breakdown
        await tab('Close Day')
        cd = await pg.locator('.panel:visible').first.inner_text()
        check('close day counts udhaar cash + salesman cash', '₹500.00' in cd and '₹900.00' in cd, cd[:400])

        # owner
        await btn('Log out').click()
        await pg.get_by_role('button', name='Owner / मालिक').click()
        await tab('Manage / प्रबंधन')
        await pg.wait_for_selector('.alert-group')
        al = await pg.locator('.alert-group').all_inner_texts()
        joined = ' '.join(al)
        check('alerts: late-sent bill, damage, salesman short, low stock, over 90 days', all(x in joined for x in ['Bill sent late', 'Damaged packs', 'Salesman hisab short', 'Low stock', 'over 90 days']), joined[:500])
        await btn('Products & rates').click()
        await pg.wait_for_selector('.prod-card')
        await pg.locator('.prod-card', has_text='Maida').filter(has_text='500 g').first.click()
        await pg.locator('.pf-rate', has_text='Retail').locator('input').fill('31')
        await pg.locator('.pf-actions .btn.primary').click()
        await pg.wait_for_selector('.success:visible')
        await tab('New Bill / नया बिल')
        check('new rate used on the counter', '₹31.00' in await pg.locator('.pack[aria-label="Maida 500 g"]').inner_text())
        await tab('Manage / प्रबंधन')
        await btn('Settings').click()
        await pg.get_by_label('Low stock alert at (packs) / कम स्टॉक चेतावनी (पैक)').fill('5')
        await btn('Save / सेव करें').click()
        await pg.wait_for_selector('.success:visible')
        check('owner changes a setting', True)
        await btn('Backup').click()
        async with pg.expect_download() as dl:
            await btn('Download backup').click()
        d = await dl.value
        await pg.wait_for_selector('text=Backup downloaded')
        check('backup downloads bills CSV', d.suggested_filename.startswith('jalan-bills-'), d.suggested_filename)

        # returns as owner
        await tab('Bills / बिल')
        await pg.locator('.bill-row:visible', has_text='Sharma Traders').first.click()
        await pg.wait_for_selector('.return-box')
        await pg.locator('.return-row', has_text='Chana Besan 1 kg').locator('input').fill('1')
        await pg.locator('.return-box input[placeholder="Reason / कारण"]').fill('torn pack')
        await pg.locator('.return-box button', has_text='Take back items').click()
        await pg.wait_for_selector('text=Already taken back')
        check('owner takes back 1 pack', 'Chana Besan 1 kg × 1' in await pg.locator('.return-box').inner_text())

        # report a problem
        await btn('Help / सहायता').click()
        await pg.locator('.modal textarea').fill('Printer not printing (test)')
        await btn('Send / भेजें').click()
        await pg.wait_for_selector('text=Sent to the owner')
        await btn('Close / बंद करें').click()
        await tab('Manage / प्रबंधन')
        await btn('Alerts').click()
        await pg.wait_for_selector('text=Printer not printing (test)')
        check('problem report reaches owner alerts', True)
        await pg.screenshot(path='/tmp/shots/v4_owner_alerts.png', full_page=True)

        # draft survives a reload
        await tab('New Bill / नया बिल')
        await pg.locator('.pack[aria-label="Sooji 500 g"]').click(); await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(300)
        await pg.reload()
        await pg.get_by_role('button', name='Counter Staff / काउंटर स्टाफ').click()
        await pg.wait_for_selector('.pgroup')
        await pg.wait_for_timeout(500)
        check('unfinished bill comes back after reload', await pg.locator('.line', has_text='Sooji').count() == 1 and await pg.locator('text=Unfinished bill brought back').count() == 1)

        check('no console errors', not errors, errors)
        await b.close()

asyncio.run(main())
fails = [r for r in R if not r[1]]
print(f'\n{len(R) - len(fails)}/{len(R)} passed')
sys.exit(1 if fails else 0)
