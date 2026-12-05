"""Click-through test of the v3 demo: product picker, type-first customer, billed-by, Manage tab."""
import asyncio, sys
from playwright.async_api import async_playwright

URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -> ' + str(detail)) if detail and not ok else ''))

async def rate_of(pg, label):
    return (await pg.locator(f'.pack[aria-label="{label}"] .pack-rate').inner_text()).strip()

async def run(width, height, tag):
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': width, 'height': height})
        pg = await ctx.new_page()
        errors = []
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)

        # ---------- counter staff ----------
        await pg.get_by_role('button', name='Counter Staff / काउंटर स्टाफ').click()
        await pg.wait_for_selector('.pgroup')
        names = await pg.locator('.pgroup-name').all_inner_texts()
        check(f'[{tag}] product names shown as headings', 'Chana Besan' in names and 'Sattu Pro' in names and 'Khaman Dhokla Mix' in names, names)
        col = await pg.eval_on_selector('.pack-size', 'e => getComputedStyle(e).color')
        check(f'[{tag}] pack text has its own dark colour', col == 'rgb(28, 25, 23)', col)
        paycol = await pg.eval_on_selector('.pay:not(.on)', 'e => getComputedStyle(e).color')
        check(f'[{tag}] payment button text has its own dark colour', paycol == 'rgb(28, 25, 23)', paycol)
        tabs = await pg.locator('.tab .tab-full').all_inner_texts()
        check(f'[{tag}] staff has no Manage tab', not any('Manage' in x for x in tabs), tabs)

        # family chips
        await pg.get_by_role('button', name='Sattu / सत्तू').click()
        names = await pg.locator('.pgroup-name').all_inner_texts()
        check(f'[{tag}] Sattu chip filters products', names == ['Sattu Pro'], names)
        await pg.get_by_role('button', name='All / सभी').click()

        # type dropdown first, default Retail, rates follow the type
        check(f'[{tag}] type dropdown defaults to Retail', await pg.input_value('#cust-type') == 'RETAIL')
        r_retail = await rate_of(pg, 'Chana Besan 1 kg')
        await pg.locator('.pack[aria-label="Chana Besan 1 kg"]').click(); await pg.keyboard.press('Enter')
        await pg.locator('.pack[aria-label="Chana Besan 1 kg"]').click(); await pg.keyboard.press('Enter')
        badge = await pg.locator('.pack[aria-label="Chana Besan 1 kg"] .pack-badge').inner_text()
        check(f'[{tag}] tapping a pack twice shows ×2', badge.strip() == '×2', badge)
        await pg.select_option('#cust-type', 'DISTRIBUTOR')
        r_dist = await rate_of(pg, 'Chana Besan 1 kg')
        check(f'[{tag}] rates change with type (Retail 120 -> Distributor 105.60)', r_retail == '₹120.00' and r_dist == '₹105.60', (r_retail, r_dist))
        total = (await pg.locator('.total').inner_text()).strip()
        check(f'[{tag}] cart re-priced at distributor rate (211.20 + 5% GST, rounded)', total == '₹222.00', total)
        warn = await pg.locator('.warn-note', has_text='Type the customer name').count()
        save_disabled = await pg.get_by_role('button', name='Save Bill / बिल सेव करें').is_disabled()
        check(f'[{tag}] distributor with no name: asks for name, Save blocked', warn == 1 and save_disabled)

        # suggestions after 2 letters, selected type first
        await pg.fill('#cust-name', 'Sh')
        sugg = await pg.locator('.pick .pick-name').all_inner_texts()
        check(f'[{tag}] suggestions after 2 letters, distributor match first', sugg[:1] == ['Sharma Traders (DUMMY)'] and 'Sharma General Store (DUMMY)' in sugg and 'Shiv Mishthan Bhandar (DUMMY)' in sugg, sugg)

        # exact name typed with the wrong type selected -> saved type is filled in and locked
        await pg.get_by_role('button', name='Clear / साफ़ करें').first.click()
        check(f'[{tag}] Clear resets type to Retail', await pg.input_value('#cust-type') == 'RETAIL')
        await pg.fill('#cust-name', 'sharma traders (dummy)')
        check(f'[{tag}] known name auto-fills Distributor', await pg.input_value('#cust-type') == 'DISTRIBUTOR')
        check(f'[{tag}] type is locked for a saved customer', await pg.locator('#cust-type').is_disabled())
        check(f'[{tag}] rate follows the saved type', await rate_of(pg, 'Chana Besan 1 kg') == '₹105.60')

        # save -> receipt shows name, type, billed by, date & time
        await pg.get_by_role('button', name='UPI / यूपीआई').click()
        await pg.get_by_role('button', name='Save Bill / बिल सेव करें').click()
        await pg.wait_for_selector('.receipt')
        rc = await pg.locator('.receipt').inner_text()
        check(f'[{tag}] receipt: customer + type', 'Sharma Traders (DUMMY)' in rc and 'Distributor / वितरक' in rc, rc)
        check(f'[{tag}] receipt: billed by + date & time', 'Billed by / बिल बनाया' in rc and 'Counter staff (demo)' in rc and 'Date & time / तारीख और समय' in rc, rc)
        check(f'[{tag}] receipt: product name on bill', 'Chana Besan 1 kg' in rc, rc)
        await pg.get_by_role('button', name='New Bill / नया बिल').last.click()

        # new name under Upper Bazar is saved with that type for next time
        await pg.select_option('#cust-type', 'UPPER_BAZAR')
        await pg.fill('#cust-name', 'Naya Kirana')
        nc = await pg.locator('.new-cust').inner_text()
        check(f'[{tag}] new customer panel says saved as Upper Bazar + needs approval', 'Upper Bazar / अपर बाज़ार' in nc and 'approval' in nc, nc)
        await pg.locator('.pack[aria-label="Sattu Pro 500 g"]').click(); await pg.keyboard.press('Enter')
        await pg.get_by_role('button', name='Save Bill / बिल सेव करें').click()
        await pg.wait_for_selector('.receipt')
        rc = await pg.locator('.receipt').inner_text()
        check(f'[{tag}] new customer bill at Upper Bazar rate', 'Naya Kirana' in rc and '₹91.08' in rc, rc)
        await pg.get_by_role('button', name='New Bill / नया बिल').last.click()
        await pg.fill('#cust-name', 'Nay')
        await pg.locator('.pick', has_text='Naya Kirana').click()
        check(f'[{tag}] next time: picking Naya Kirana fills Upper Bazar', await pg.input_value('#cust-type') == 'UPPER_BAZAR' and await pg.locator('#cust-type').is_disabled())
        check(f'[{tag}] staff-added non-retail shows approval pending', await pg.locator('.cust-chosen .pending-chip').count() == 1)
        await pg.get_by_role('button', name='Clear / साफ़ करें').first.click()

        # Bills list shows time and billed by
        await pg.get_by_role('button', name='Bills / बिल').first.click()
        await pg.wait_for_selector('.bill-row >> visible=true')
        rows = await pg.locator('.bill-row >> visible=true').all_inner_texts()
        check(f'[{tag}] bills list: 2 bills with billed-by and time', len(rows) == 2 and all('Billed by / बिल बनाया: Counter staff (demo)' in r and '🕒' in r for r in rows), rows)

        # ---------- owner ----------
        lo = pg.get_by_role('button', name='Log out / लॉग आउट')
        if await lo.first.is_visible(): await lo.first.click()
        else:
            await pg.locator('.who-btn').click()
            await pg.locator('.modal button', has_text='Log out').click()
        await pg.get_by_role('button', name='Owner / मालिक').click()
        await pg.get_by_role('button', name='Manage / प्रबंधन').click()
        await pg.locator('.manage-nav button', has_text='Customers').click()
        await pg.wait_for_selector('.mrow')
        rows = await pg.locator('.mrow').all_inner_texts()
        check(f'[{tag}] Manage lists 4 types with Hindi names', len(rows) == 4 and 'Upper Bazar / अपर बाज़ार' in rows[1], rows)

        await pg.get_by_placeholder('Name in English / अंग्रेज़ी में नाम').fill('Wholesale')
        await pg.get_by_placeholder('Name in Hindi / हिन्दी में नाम').fill('थोक')
        await pg.locator('.madd select').select_option('DISTRIBUTOR')
        await pg.get_by_role('button', name='Add customer type / ग्राहक प्रकार जोड़ें').click()
        await pg.wait_for_selector('.success >> visible=true')
        check(f'[{tag}] owner adds Wholesale / थोक', await pg.locator('.mrow', has_text='Wholesale / थोक').count() == 1)
        check(f'[{tag}] add form cleared after adding', await pg.locator('.madd input').evaluate_all('es => es.map(e => e.value)') == ['', ''])

        await pg.get_by_placeholder('Name in English / अंग्रेज़ी में नाम').fill('wholesale')
        await pg.get_by_placeholder('Name in Hindi / हिन्दी में नाम').fill('थोक')
        await pg.get_by_role('button', name='Add customer type / ग्राहक प्रकार जोड़ें').click()
        err = await pg.locator('.error >> visible=true').first.inner_text()
        check(f'[{tag}] duplicate type name refused in English / Hindi', 'already exists' in err and 'पहले से' in err, err)

        # rename
        await pg.locator('.mrow', has_text='Wholesale / थोक').get_by_role('button', name='Edit / बदलें').click()
        await pg.locator('.mrow .medit').get_by_label('Name in English / अंग्रेज़ी में नाम').fill('Wholesale Buyer')
        await pg.locator('.mrow .medit').get_by_label('Name in Hindi / हिन्दी में नाम').fill('थोक खरीदार')
        await pg.locator('.mrow .medit').get_by_role('button', name='Save / सेव करें').click()
        await pg.wait_for_selector('.mrow:has-text("Wholesale Buyer / थोक खरीदार")')
        check(f'[{tag}] owner renames type', True)

        # remove with customers -> refused; remove empty type -> removed; restore
        await pg.locator('.mrow', has_text='Upper Bazar').get_by_role('button', name='Remove / हटाएँ').click()
        err = await pg.locator('.error >> visible=true').first.inner_text()
        check(f'[{tag}] cannot remove a type that has customers', 'still has active customers' in err, err)
        await pg.locator('.mrow', has_text='Wholesale Buyer').get_by_role('button', name='Remove / हटाएँ').click()
        await pg.wait_for_selector('.mrow.off')
        check(f'[{tag}] empty type removed (shown as Removed)', 'Removed' in await pg.locator('.mrow.off').inner_text())

        await pg.get_by_role('button', name='New Bill / नया बिल').first.click()
        opts = await pg.locator('#cust-type option').all_inner_texts()
        check(f'[{tag}] removed type not in the counter dropdown', not any('Wholesale' in o for o in opts), opts)

        await pg.get_by_role('button', name='Manage / प्रबंधन').click()
        await pg.locator('.mrow', has_text='Wholesale Buyer').get_by_role('button', name='Restore / वापस लाएँ').click()
        await pg.wait_for_function("() => !document.querySelector('.mrow.off')")
        await pg.get_by_role('button', name='New Bill / नया बिल').first.click()
        await pg.select_option('#cust-type', 'WHOLESALE')
        check(f'[{tag}] restored type usable, rates copied from Distributor', await rate_of(pg, 'Chana Besan 1 kg') == '₹105.60')
        await pg.select_option('#cust-type', 'RETAIL')

        # customers: pending filter, approve + credit, change type
        await pg.get_by_role('button', name='Manage / प्रबंधन').click()
        chip = await pg.locator('h2 .pending-chip').inner_text()
        check(f'[{tag}] customers header shows 1 pending', chip.startswith('1'), chip)
        await pg.get_by_label('Approval pending only / केवल मंज़ूरी बाकी').check()
        rows = await pg.locator('.cust-row-btn').all_inner_texts()
        check(f'[{tag}] pending filter shows Naya Kirana only', len(rows) == 1 and 'Naya Kirana' in rows[0], rows)
        await pg.locator('.cust-row-btn', has_text='Naya Kirana').click()
        await pg.get_by_label('Approved / मंज़ूर').check()
        await pg.get_by_label('Credit allowed / उधार की अनुमति').check()
        await pg.locator('.medit select').select_option('DISTRIBUTOR')
        await pg.locator('.medit').get_by_role('button', name='Save / सेव करें').click()
        await pg.wait_for_selector('.success >> visible=true')
        await pg.get_by_label('Approval pending only / केवल मंज़ूरी बाकी').uncheck()
        row = await pg.locator('.cust-row-btn', has_text='Naya Kirana').inner_text()
        check(f'[{tag}] owner approved, gave credit, moved to Distributor', 'Distributor / वितरक' in row and 'Credit / उधार: Yes / हाँ' in row and 'pending' not in row, row)

        # owner bills Naya Kirana on credit now
        await pg.get_by_role('button', name='New Bill / नया बिल').first.click()
        await pg.fill('#cust-name', 'Naya Kirana')
        try:
            await pg.wait_for_function("() => document.querySelector('#cust-type').value === 'DISTRIBUTOR'", timeout=3000)
        except Exception:
            pass
        check(f'[{tag}] counter now fills Distributor for Naya Kirana', await pg.input_value('#cust-type') == 'DISTRIBUTOR')
        credit_enabled = await pg.locator('.pay', has_text='Credit / उधार').is_enabled()
        check(f'[{tag}] credit now allowed for Naya Kirana', credit_enabled)

        await pg.screenshot(path=f'/tmp/shots/v3_{tag}_owner_bill.png', full_page=True)
        await pg.get_by_role('button', name='Manage / प्रबंधन').click()
        await pg.screenshot(path=f'/tmp/shots/v3_{tag}_manage.png', full_page=True)
        check(f'[{tag}] no console errors', not errors, errors)
        await b.close()

async def shots():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for tag, w, h in [('desk', 1366, 768), ('phone', 390, 844)]:
            ctx = await b.new_context(viewport={'width': w, 'height': h})
            pg = await ctx.new_page()
            await pg.goto(URL)
            await pg.get_by_role('button', name='Counter Staff / काउंटर स्टाफ').click()
            await pg.wait_for_selector('.pgroup')
            await pg.locator('.pack[aria-label="Chana Besan 1 kg"]').click(); await pg.keyboard.press('Enter')
            await pg.locator('.pack[aria-label="Sattu Pro 500 g"]').click(); await pg.keyboard.press('Enter')
            await pg.locator('.pack[aria-label="Sattu Pro 500 g"]').click(); await pg.keyboard.press('Enter')
            await pg.fill('#cust-name', 'Sh')
            await pg.screenshot(path=f'/tmp/shots/v3_{tag}_staff.png', full_page=(tag == 'phone'))
            await ctx.close()
        await b.close()

asyncio.run(run(1366, 768, 'desk'))
asyncio.run(run(390, 844, 'phone'))
asyncio.run(shots())
fails = [r for r in results if not r[1]]
print(f'\n{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails else 0)
