\set ON_ERROR_STOP 1
\pset footer off
-- ---------- set up 4 logins ----------
insert into auth.users values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333'),
  ('44444444-4444-4444-4444-444444444444');
insert into public.profiles (id, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'Counter Staff', 'staff'),
  ('22222222-2222-2222-2222-222222222222', 'CMA',           'cma'),
  ('33333333-3333-3333-3333-333333333333', 'Owner',         'owner');
-- 4444 has a login but no staff profile (an outsider)

-- helper to check "this must fail"
create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'FAIL: it was allowed -> ' || sql;
exception when others then
  return 'PASS (blocked): ' || sqlerrm;
end $$;

-- =========== AS COUNTER STAFF ===========
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

\echo '--- T1 walk-in: 2 x Sattu 500g + 1 x Besan 1kg, cash (expect 2*62 + 110 = 234.00)'
select bill_no, customer_type, payment_mode, total from create_bill(1, 'CASH', '[{"product_id":4,"qty":2},{"product_id":1,"qty":1}]', 'counter-1');

\echo '--- T2 distributor Sharma: 10 x Besan 1kg on udhaar (expect 10*96.80 = 968.00)'
select bill_no, customer_type, payment_mode, total from create_bill(2, 'UDHAAR', '[{"product_id":1,"qty":10}]', 'counter-1');

\echo '--- T3 must fail: udhaar for walk-in cash customer'
select pg_temp.expect_fail($$select create_bill(1, 'UDHAAR', '[{"product_id":1,"qty":1}]')$$);
\echo '--- T4 must fail: empty bill'
select pg_temp.expect_fail($$select create_bill(1, 'CASH', '[]')$$);
\echo '--- T5 must fail: quantity 0'
select pg_temp.expect_fail($$select create_bill(1, 'CASH', '[{"product_id":1,"qty":0}]')$$);
\echo '--- T6 must fail: staff changing a rate'
select pg_temp.expect_fail($$select set_rate(1, 'RETAIL', 1)$$);
\echo '--- T7 must fail: staff writing a bill directly, skipping the rules'
select pg_temp.expect_fail($$insert into bills (bill_no, fy, seq, customer_id, customer_type, payment_mode, total, created_by) values ('FAKE', '26-27', 999, 1, 'RETAIL', 'CASH', 1, '11111111-1111-1111-1111-111111111111')$$);
\echo '--- T8 must fail: staff inserting a cheaper rate directly'
select pg_temp.expect_fail($$insert into prices (product_id, customer_type, rate) values (1, 'RETAIL', 1)$$);
\echo '--- T9 must fail: staff cancelling a bill'
select pg_temp.expect_fail($$select cancel_bill(1, 'test')$$);
\echo '--- T10 staff tries to delete a bill (should delete 0 rows)'
delete from bills where id = 1;
select count(*) as bills_still_there from bills;

\echo '--- T11 staff records stock-in of 50 x Sattu 1kg'
select product_id, qty, reason from stock_in(3, 50, 'Load from Tatisilwai');

-- =========== AS CMA ===========
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);

\echo '--- T12 CMA raises retail Besan 1kg to 115'
select product_id, customer_type, rate from set_rate(1, 'RETAIL', 115);

-- back to staff for the next bill
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
\echo '--- T13 next walk-in bill uses new rate (expect 115.00); old bill line still 110'
select bill_no, total from create_bill(1, 'UPI', '[{"product_id":1,"qty":1}]');
select b.bill_no, bi.rate from bill_items bi join bills b on b.id = bi.bill_id where bi.product_id = 1 and b.customer_type = 'RETAIL' order by b.id;

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
\echo '--- T14 must fail: cancel without a reason'
select pg_temp.expect_fail($$select cancel_bill(1, '')$$);
\echo '--- T15 CMA cancels bill 1 with a reason; stock should come back'
select bill_no, status, cancel_reason from cancel_bill(1, 'Customer returned goods');
\echo '--- T16 must fail: cancelling the same bill twice'
select pg_temp.expect_fail($$select cancel_bill(1, 'again')$$);

\echo '--- T17 stock on hand (opening 100 each)'
\echo '    Besan 1kg: 100 -1 -10 +1(cancel) -1 = 89 | Sattu 1kg: 100 +50 = 150 | Sattu 500g: 100 -2 +2(cancel) = 100'
select product_id, name, pack_size, qty from stock_on_hand where product_id in (1, 3, 4) order by product_id;

-- =========== OUTSIDERS ===========
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
\echo '--- T18 must fail: logged-in outsider (no staff profile) making a bill'
select pg_temp.expect_fail($$select create_bill(1, 'CASH', '[{"product_id":1,"qty":1}]')$$);
\echo '--- T19 outsider sees no products and no bills (expect 0 and 0)'
select (select count(*) from products) as products_visible, (select count(*) from bills) as bills_visible;

reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
\echo '--- T20 must fail: logged-out visitor reading bills'
select pg_temp.expect_fail($$select count(*) from bills$$);
\echo '--- T21 must fail: logged-out visitor making a bill'
select pg_temp.expect_fail($$select create_bill(1, 'CASH', '[{"product_id":1,"qty":1}]')$$);
reset role;

-- =========== DAY END ===========
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
\echo '--- T22 day-end: active bills today = Sharma udhaar 968 + UPI 115 (bill 1 cancelled), cash expected 0. Galla has 0.'
select close_date, bills_count, expected_cash, counted_cash, difference, upi_total, udhaar_total from close_day(0, 'test close');
\echo '--- T23 must fail: billing after day is closed'
select pg_temp.expect_fail($$select create_bill(1, 'CASH', '[{"product_id":1,"qty":1}]')$$);
\echo '--- T24 must fail: staff reopening the day'
select pg_temp.expect_fail($$select reopen_day(today_ist())$$);
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
\echo '--- T25 owner reopens the day; billing works again'
select reopen_day(today_ist());
select bill_no, total from create_bill(1, 'CASH', '[{"product_id":2,"qty":3}]');
reset role;

-- =========== HARD LOCKS (even the database admin) ===========
\echo '--- T26 must fail: admin deleting a bill'
select pg_temp.expect_fail($$delete from bills where id = 2$$);
\echo '--- T27 must fail: admin editing a bill total'
select pg_temp.expect_fail($$update bills set total = 1 where id = 2$$);
\echo '--- T28 must fail: admin editing an old rate'
select pg_temp.expect_fail($$update prices set rate = 1 where id = 1$$);

\echo '--- T29 sales summary views'
select * from daily_sales_by_type order by customer_type, payment_mode;
