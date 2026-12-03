\set ON_ERROR_STOP 1
\pset footer off
-- Runs after 12_tests_v3.sql (1111 staff, 2222 CMA, 3333 owner)
create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: it was allowed -> ' || sql;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.rows_changed(sql text) returns int language plpgsql as $$
declare n int; begin execute sql; get diagnostics n = row_count; return n; end $$;
create or replace function pg_temp.stock(p bigint) returns numeric language sql as $$ select qty from stock_on_hand where product_id = p $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

\echo '--- X1 same bill sent twice (client_ref) -> one bill'
select bill_no from create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]', 'dev1', 0, null, null, null, null, 'dev1-0001');
select bill_no from create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]', 'dev1', 0, null, null, null, null, 'dev1-0001');
select count(*) as bills_with_ref from bills where client_ref = 'dev1-0001';

\echo '--- X2 offline bill keeps the rate valid when it was made (rate changed after)'
select clock_timestamp() as t0 \gset
select pg_sleep(1.1);
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select rate as new_retail_rate from set_rate(2, 'RETAIL', 999);
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select b.bill_no, b.offline_at is not null as offline, bi.rate as rate_used
  from create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]', 'dev1', 0, null, null, null, null, 'dev1-0002', :'t0') b
  join bill_items bi on bi.bill_id = b.id;
select bi.rate as online_rate_now from create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]') b join bill_items bi on bi.bill_id = b.id;

\echo '--- X3 must fail: offline bill older than 18 hours'
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]', null, 0, null, null, null, null, 'old-1', now() - interval '20 hours')$$);

\echo '--- X4 scheme buy 10 get 1 free on product 1: 21 bought -> 2 free, stock -23'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
insert into schemes (name, product_id, buy_qty, free_qty, created_by) values ('10+1', 1, 10, 1, '33333333-3333-3333-3333-333333333333');
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.stock(1) as stock_before \gset
select b.id as scheme_bill, b.total from create_bill_v3((select id from customers where name='Verma Agency'), 'CASH', '[{"product_id":1,"qty":21}]') b \gset
select :scheme_bill as bill, :'total' as total, (select string_agg(qty || case when is_free then ' free' else ' paid' end, ', ' order by is_free) from bill_items where bill_id = :scheme_bill) as lines,
       :stock_before - pg_temp.stock(1) as stock_used;

\echo '--- X5 credit limit: limit 300 for Verma; staff udhaar above it fails; payment lowers balance'
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select pg_temp.rows_changed($$update customers set credit_limit = 300 where name = 'Verma Agency'$$) as limit_set;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select balance as verma_balance_before from customer_ledger where name = 'Verma Agency';
select pg_temp.expect_fail($$select create_bill_v3((select id from customers where name='Verma Agency'), 'UDHAAR', '[{"product_id":1,"qty":3}]')$$);
select amount, mode from record_payment((select id from customers where name='Verma Agency'), 150, 'CASH', 'part payment');
select balance, due_0_30, last_payment_date = today_ist() as paid_today from customer_ledger where name = 'Verma Agency';
select total as udhaar_bill_now_fits from create_bill_v3((select id from customers where name='Verma Agency'), 'UDHAAR', '[{"product_id":1,"qty":1}]');

\echo '--- X6 cancel payment: staff blocked, owner allowed, balance goes back up'
select pg_temp.expect_fail($$select cancel_payment((select max(id) from payments), 'wrong entry')$$);
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select reason from cancel_payment((select max(id) from payments), 'wrong entry');
select balance as balance_after_cancel from customer_ledger where name = 'Verma Agency';

\echo '--- X7 returns: owner takes back 1 pack (cash, restock); too many fails; staff fails'
select pg_temp.stock(1) as s1 \gset
select qty, amount, refund_mode, restocked from return_items(:scheme_bill, '[{"product_id":1,"qty":1}]', 'torn pack swapped', 'CASH', true);
select pg_temp.stock(1) - :s1 as stock_back;
select pg_temp.expect_fail($$select return_items(:scheme_bill, '[{"product_id":1,"qty":21}]', 'x', 'CASH', true)$$);
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.expect_fail(format($$select return_items(%s, '[{"product_id":1,"qty":1}]', 'x', 'CASH', true)$$, :scheme_bill));

\echo '--- X8 staff records 2 damaged packs'
select qty, reason, note from record_damage(3, 2, 'rat damage');

\echo '--- X9 salesman: load 20 + 5, return 5, cash 2000'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
insert into salesmen (name, rate_type) values ('Raju', 'RETAIL');
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select id as trip from trip_load((select id from salesmen where name='Raju'), '[{"product_id":4,"qty":20}]') \gset
select id = :trip as same_trip_on_second_load from trip_load((select id from salesmen where name='Raju'), '[{"product_id":4,"qty":5}]');
select pg_temp.expect_fail(format($$select trip_settle(%s, '[{"product_id":4,"qty":30}]', 0, 0, 0)$$, :trip));
select expected_value, cash, upi, credit_amount, difference from trip_settle(:trip, '[{"product_id":4,"qty":5}]', 1000, 200, 0, null, 'short');
select pg_temp.expect_fail(format($$select trip_settle(%s, '[]', 0, 0, 0)$$, :trip));

\echo '--- X10 problem report: staff sends; staff cannot mark fixed; owner sees it'
insert into problem_reports (reporter_name, message, screen) values ('Counter Staff', 'Printer not printing', 'NewBill');
select pg_temp.rows_changed($$update problem_reports set status = 'FIXED'$$) as staff_fix_rows;

\echo '--- X11 close day counts every cash movement'
select cash_bills, cash_payments, cash_refunds, salesman_cash, expected_cash from close_day(5000, 'test');

\echo '--- X12 owner alerts and usual items'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select kind, count(*) from owner_alerts group by kind order by kind;
select p.name, u.times, u.qty from usual_items((select id from customers where name='Verma Agency')) u join products p on p.id = u.product_id;

\echo '--- X13 must fail: anyone editing or deleting payments / returns / trips'
reset role;
select pg_temp.expect_fail($$update payments set amount = 1$$);
select pg_temp.expect_fail($$delete from bill_returns$$);
select pg_temp.expect_fail($$delete from trip_moves$$);
