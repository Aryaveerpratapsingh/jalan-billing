"""Products & rates (v10): add with all rates in one form, edit a rate, clear a rate, stop/start, delete unused, can't delete used."""
import asyncio, re
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html?app=admin'
R = []
def check(n, ok, d=''):
    R.append(ok); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(**p.devices['Pixel 7']); pg = await ctx.new_page()
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('.auth-card')
        await pg.locator('.af input').nth(0).fill('titu'); await pg.locator('.af input').nth(1).fill('demo1234')
        await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_selector('.hero-card')
        await pg.locator('.nav-item', has_text='Manage').click(); await pg.locator('.menu-row', has_text='Products').click()
        await pg.wait_for_selector('.prod-card')
        n0 = await pg.locator('.prod-card').count()
        first = await pg.locator('.prod-card').first.inner_text()
        check('Cards show a rate for each customer type', all(x in first for x in ['Retail', 'Upper Bazar', 'Distributor']), first)
        await pg.screenshot(path='/tmp/shots/v10_list.png')

        # add a new product with rates in one form
        await pg.locator('.prods-add').tap(); await pg.wait_for_selector('.pform')
        name = pg.locator('.pform input').first
        box = await name.bounding_box()
        check('Opens as a full page with the name box visible at the top', await pg.locator('.fpage').count() == 1 and box and 0 < box['y'] < 400, box)
        body = pg.locator('.fpage-body')
        await body.evaluate('e => e.scrollTo(0, e.scrollHeight)'); await pg.wait_for_timeout(200)
        bottom = await body.evaluate('e => e.scrollTop')
        await body.evaluate('e => e.scrollTo(0, 0)'); await pg.wait_for_timeout(200)
        check('Page scrolls down and back up', bottom > 300 and await body.evaluate('e => e.scrollTop') == 0, bottom)
        await name.tap(); await pg.keyboard.type('Typed By Touch')
        check('Name can be tapped and typed', await name.input_value() == 'Typed By Touch')
        await name.fill('')
        await pg.mouse.click(5, 300); await pg.wait_for_timeout(300)
        check('Touching the page edge does not close the form', await pg.locator('.fpage').count() == 1)
        check('Save button always visible in the top bar', await pg.locator('.fpage-save').is_visible())
        save = pg.locator('.fpage-save')
        check('Save is off until name, pack and a rate are given', await save.is_disabled() and 'Give at least one rate' in await pg.locator('.pf-todo').inner_text())
        await pg.locator('.pform input').first.fill('Test Sattu')
        await pg.locator('.pform .chip', has_text='2 kg').click()
        await pg.locator('.pf-rate', has_text='Retail').locator('input').fill('240')
        await pg.locator('.pf-rate', has_text='Upper Bazar').locator('input').fill('230')
        await pg.locator('.pform button', has_text=re.compile(r'Use ₹240 for the empty')).click()
        vals = await pg.locator('.pf-rate input').evaluate_all('es => es.map(e => e.value)')
        check('"Use ₹240 for the empty ones" fills only empty rates', vals[0] == '240' and vals[1] == '230' and all(v == '240' for v in vals[2:]), vals)
        await pg.locator('.pform .chip', has_text='5%').click()
        await pg.screenshot(path='/tmp/shots/v10_form.png')
        await save.click(); await pg.wait_for_timeout(700)
        card = pg.locator('.prod-card', has_text='Test Sattu')
        ct = await card.inner_text()
        check('Form closed after saving', await pg.locator('.fpage').count() == 0)
        check('New product saved with all rates and GST', await card.count() == 1 and '₹240.00' in ct and '₹230.00' in ct and 'GST 5%' in ct, ct)
        check('Success message', 'Added Test Sattu 2 kg' in await pg.locator('.success').inner_text())

        # duplicate refused
        await pg.locator('.prods-add').click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pform input').first.fill('test sattu'); await pg.locator('.pform .chip', has_text='2 kg').click()
        await pg.locator('.pf-rate', has_text='Retail').locator('input').fill('1')
        await pg.locator('.pform .chip', has_text='5%').click()
        await pg.locator('.pf-actions .btn.primary').click(); await pg.wait_for_timeout(500)
        check('Same name + pack refused with a clear message', 'already exists' in await pg.locator('.pform .error').first.inner_text())
        await pg.locator('.pf-actions .btn.ghost').click(); await pg.wait_for_timeout(300)

        # edit: change a rate, clear a rate
        await card.click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pf-rate', has_text='Retail').locator('input').fill('250')
        check('Shows the old rate while changing', 'was ₹240.00' in await pg.locator('.pf-rate', has_text='Retail').inner_text())
        await pg.locator('.pf-rate', has_text='Pandra').locator('input').fill('')
        await pg.locator('.pf-actions .btn.primary').click(); await pg.wait_for_timeout(700)
        ct = await card.inner_text()
        check('Rate changed and cleared rate shows as —', '₹250.00' in ct and 'no rate for Pandra' in ct, ct)
        check('"Missing rates" filter appears', await pg.locator('.fam-chip', has_text='Missing rates').count() == 1)

        # stop / start
        await card.click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pf-opt button', has_text='Stop').click(); await pg.wait_for_timeout(600)
        check('Stopped product leaves the Selling list', await card.count() == 0)
        await pg.locator('.fam-chip', has_text='Stopped').click(); await pg.wait_for_timeout(300)
        check('…and is under Stopped', await pg.locator('.prod-card', has_text='Test Sattu').count() == 1)
        await pg.locator('.prod-card', has_text='Test Sattu').click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pf-opt button', has_text='Start').click(); await pg.wait_for_timeout(600)
        await pg.locator('.fam-chip', has_text='Selling').click(); await pg.wait_for_timeout(300)
        check('Start selling brings it back', await card.count() == 1)

        # delete unused (with confirm)
        await card.click(); await pg.wait_for_selector('.pform')
        await pg.locator('.pf-opt button', has_text='Delete').tap(); await pg.wait_for_timeout(300)
        dlg = pg.locator('.cdialog')
        bb = await dlg.bounding_box()
        vp = pg.viewport_size
        check('Delete question pops up in the middle of the screen (no scrolling needed)',
              await dlg.count() == 1 and bb and bb['y'] > 0 and bb['y'] + bb['height'] < vp['height'] and 'Delete Test Sattu 2 kg?' in await dlg.inner_text(), bb)
        await pg.locator('.cdialog .btn.ghost').tap(); await pg.wait_for_timeout(300)
        check('"Keep it" closes the question and keeps the product', await dlg.count() == 0 and await pg.locator('.fpage').count() == 1)
        await pg.locator('.pf-opt button', has_text='Delete').tap(); await pg.wait_for_timeout(300)
        await pg.locator('.cdialog .btn.danger').tap(); await pg.wait_for_timeout(800)
        check('Unused product deleted', await card.count() == 0 and 'Deleted Test Sattu' in await pg.locator('.success').inner_text())
        check('Back to the original count', await pg.locator('.prod-card').count() == n0)

        # used product: no delete, explains why
        await pg.locator('.prod-card').first.click(); await pg.wait_for_selector('.pform')
        dz = await pg.locator('.pf-danger').inner_text()
        check('Used product: no Delete button, says Stop instead', await pg.locator('.pf-opt button', has_text='Delete').count() == 0 and "Can't delete" in dz, dz)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
