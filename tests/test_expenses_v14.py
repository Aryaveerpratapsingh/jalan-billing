"""v14: Expenses tab on the counter POS. Cash taken from the galla is saved, shown in the list, can be
cancelled with a reason, and Close Day expects that much less cash. Owners see it on Home."""
import asyncio, os, re
from playwright.async_api import async_playwright
URL = 'file:///home/claude/jalan-billing/dist-demo/index.html'
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
R = []
def check(n, ok, d=''):
    R.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + ('' if ok else '  -> ' + str(d)[:300]))
num = lambda s: float(re.sub(r'[^0-9.\-]', '', s) or 0)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        async def login(u, fresh=True):
            if fresh: await pg.goto(URL)
            await pg.wait_for_selector('.auth-card')
            await pg.locator('.af input').nth(0).fill(u); await pg.locator('.af input').nth(1).fill('demo1234')
            await pg.locator('.auth-btn', has_text='Log in').click(); await pg.wait_for_timeout(1200)
        async def tab(name):
            await pg.locator('nav.tabs button', has_text=name).first.click(); await pg.wait_for_timeout(500)
        async def close_expected():
            row = pg.locator('.screen:visible tr, div:not([hidden]) > section.panel tr', has_text='Expected cash').first
            return num(await row.locator('td.num').inner_text())

        await login('counter')
        tabs = await pg.locator('nav.tabs button').all_inner_texts()
        check('Counter staff sees the Expenses tab, before Close Day', any('Expenses' in x for x in tabs) and
              [i for i, x in enumerate(tabs) if 'Expenses' in x][0] < [i for i, x in enumerate(tabs) if 'Close Day' in x][0], tabs)

        await tab('Close Day'); await pg.wait_for_timeout(400)
        before = await close_expected()
        check('Close Day shows a Cash expenses line', await pg.locator('tr', has_text='Cash expenses').count() > 0)

        await tab('Expenses')
        save = pg.locator('button', has_text='Save expense')
        check('Save is off until a type and amount are chosen', await save.is_disabled())
        await pg.locator('.exp-cats button[data-cat="SALARY"]').click()
        await pg.locator('.exp-amount').fill('2000')
        check('Salary needs a name before saving', await save.is_disabled())
        await pg.get_by_label(re.compile('Whose salary')).fill('Ramesh (advance)')
        check('Salary with a name can be saved', not await save.is_disabled())
        await save.click(); await pg.wait_for_timeout(200)
        check('Asks to confirm with the amount', await pg.locator('.confirm-box', has_text='2,000').count() == 1)
        await pg.locator('.confirm-box button', has_text='Confirm').click(); await pg.wait_for_timeout(700)
        check('Saved message shown', await pg.locator('.success', has_text='Expense saved').count() == 1)

        await pg.locator('.exp-cats button[data-cat="TEA"]').click()
        await pg.locator('.exp-amount').fill('300')
        await pg.get_by_label(re.compile('^Details')).fill('2 coffee packs for the machine')
        await save.click(); await pg.locator('.confirm-box button', has_text='Confirm').click(); await pg.wait_for_timeout(700)
        await pg.locator('.exp-cats button[data-cat="OTHER"]').click()
        await pg.locator('.exp-amount').fill('50')
        check('Other needs details before saving', await save.is_disabled())
        await pg.get_by_label(re.compile('What was it for')).fill('typed wrong')
        await save.click(); await pg.locator('.confirm-box button', has_text='Confirm').click(); await pg.wait_for_timeout(700)

        rows = pg.locator('.exp-table tbody tr')
        check('List shows 3 expenses + total row', await rows.count() == 4, await rows.count())
        total = num(await pg.locator('.exp-total').inner_text())
        check('Total is 2,350', total == 2350, total)

        # cancel the wrong one (newest is on top)
        await pg.locator('.exp-cancel-btn').first.click()
        cbtn = pg.locator('.exp-cancel .btn.danger')
        check('Cancel needs a reason', await cbtn.is_disabled())
        await pg.locator('.exp-cancel input').fill('typed by mistake'); await cbtn.click(); await pg.wait_for_timeout(700)
        check('Cancelled entry stays on record, struck through', await pg.locator('.exp-table tr.strike', has_text='typed by mistake').count() == 1)
        total = num(await pg.locator('.exp-total').inner_text())
        check('Total drops to 2,300 after cancel', total == 2300, total)

        await tab('Close Day'); await pg.wait_for_timeout(500)
        after = await close_expected()
        check('Close Day expects 2,300 less cash', round(before - after, 2) == 2300, (before, after))
        exp_line = num(await pg.locator('tr', has_text='Cash expenses').first.locator('td.num').inner_text())
        check('Close Day expenses line = 2,300', exp_line == 2300, exp_line)

        # close the day with exactly the expected cash -> matched
        counted = max(after, 0)   # the demo has no cash bills today, so expected can be below 0
        await pg.locator('label', has_text='Cash counted').locator('input').fill(str(counted))
        await pg.locator('button', has_text='Close Day').last.click(); await pg.wait_for_timeout(200)
        await pg.locator('.confirm-box button', has_text='Confirm').click(); await pg.wait_for_timeout(800)
        diff_row = pg.locator('tr', has_text='Difference').first
        check('Saved difference = counted - expected (expenses taken off)', round(num(await diff_row.locator('td.num').inner_text()) - (counted - after), 2) == 0, (await diff_row.inner_text(), counted, after))
        check('Closed summary keeps the expenses line', await pg.locator('tr', has_text='Cash expenses').count() >= 1)

        await tab('Expenses'); await pg.wait_for_timeout(500)
        check('After close: no new expenses, form hidden', await pg.locator('.exp-cats').count() == 0 and await pg.locator('.exp-cancel-btn').count() == 0)

        # owner phone app: Home card
        await pg.locator('button:visible', has_text='Log out').first.click(); await pg.wait_for_timeout(600)
        await login('titu', fresh=False)   # same page: the demo keeps today's data in memory
        card = pg.locator('[data-card="expenses"]')
        await card.scroll_into_view_if_needed(); await pg.wait_for_timeout(600)
        check('Home has a Cash expenses card', await card.count() == 1)
        ht = num(await card.locator('.hexp-total').inner_text())
        check('Home card total today = 2,300', ht == 2300, ht)
        check('Home card lists the cancelled one too, struck', await card.locator('.hexp-row.strike').count() == 1)
        await card.locator('.psales-seg button').nth(1).click(); await pg.wait_for_timeout(600)
        hm = num(await card.locator('.hexp-total').inner_text())
        check('Month total >= day total', hm >= 2300, hm)
        check('No page errors', not errors, errors[:3])
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
