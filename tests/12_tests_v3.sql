\set ON_ERROR_STOP 1
\pset footer off
-- Runs after 11_tests_v2.sql (same users: 1111 staff, 2222 CMA, 3333 owner)
create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: it was allowed -> ' || sql;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.rows_changed(sql text) returns int language plpgsql as $$
declare n int; begin execute sql; get diagnostics n = row_count; return n; end $$;

-- the v2 tests set the staff limit to 2%; put it back to 5%
update settings set num_value = 5 where key = 'max_staff_discount_pct';

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

\echo '--- W1 staff sees the 4 types with English + Hindi names, Retail first'
select code, name, name_hi, sort_order, active from customer_types order by sort_order;

\echo '--- W2 staff cannot rename or remove a type (0 rows changed)'
select pg_temp.rows_changed($$update customer_types set name = 'Hacked' where code = 'RETAIL'$$) as staff_rename_rows,
       pg_temp.rows_changed($$update customer_types set active = false where code = 'PANDRA'$$) as staff_remove_rows;

\echo '--- W3 must fail: staff cannot add a type'
select pg_temp.expect_fail($$select add_customer_type('Wholesale', 'थोक', 'DISTRIBUTOR')$$);

\echo '--- W4 owner adds Wholesale / थोक, rates copied from Distributor'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select code, name, name_hi, sort_order, active from add_customer_type('  Wholesale ', 'थोक', 'DISTRIBUTOR');
select (select count(*) from current_prices where customer_type = 'WHOLESALE') as wholesale_rates,
       (select count(*) from current_prices where customer_type = 'DISTRIBUTOR') as distributor_rates,
       (select count(*) from current_prices w join current_prices d using (product_id)
         where w.customer_type = 'WHOLESALE' and d.customer_type = 'DISTRIBUTOR' and w.rate = d.rate) as same_rates;

\echo '--- W5 must fail: same name again; missing Hindi; unknown copy-from type'
select pg_temp.expect_fail($$select add_customer_type('wholesale', 'थोक', 'RETAIL')$$);
select pg_temp.expect_fail($$select add_customer_type('Hotel', '', 'RETAIL')$$);
select pg_temp.expect_fail($$select add_customer_type('Hotel', 'होटल', 'NOPE')$$);

\echo '--- W6 CMA renames it to Wholesale Buyer / थोक खरीदार'
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select pg_temp.rows_changed($$update customer_types set name = ' Wholesale  Buyer ', name_hi = 'थोक खरीदार' where code = 'WHOLESALE'$$) as cma_rename_rows;
select code, name, name_hi from customer_types where code = 'WHOLESALE';

\echo '--- W7 must fail: changing a type code; renaming to an existing name'
select pg_temp.expect_fail($$update customer_types set code = 'WS' where code = 'WHOLESALE'$$);
select pg_temp.expect_fail($$update customer_types set name = 'retail' where code = 'WHOLESALE'$$);

\echo '--- W8 staff bills a NEW customer under Wholesale Buyer: copied rate used, billed-by name saved'
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select bill_no, customer_name, customer_type, total, billed_by_name, bill_time is not null as has_time
  from create_bill_v2(null, 'CASH', '[{"product_id":1,"qty":1}]', null, 0, null, 'Kumar Wholesale', 'WHOLESALE');

\echo '--- W9 must fail: owner removes Wholesale Buyer while it has an active customer'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select pg_temp.expect_fail($$update customer_types set active = false where code = 'WHOLESALE'$$);

\echo '--- W10 owner moves the customer to Distributor, then removing the type works'
select pg_temp.rows_changed($$update customers set customer_type = 'DISTRIBUTOR' where name = 'Kumar Wholesale'$$) as moved;
select pg_temp.rows_changed($$update customer_types set active = false where code = 'WHOLESALE'$$) as removed;

\echo '--- W11 must fail: new customer under the removed type; moving a customer into it'
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.expect_fail($$select create_bill_v2(null, 'CASH', '[{"product_id":1,"qty":1}]', null, 0, null, 'Late Buyer', 'WHOLESALE')$$);
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select pg_temp.expect_fail($$update customers set customer_type = 'WHOLESALE' where name = 'Kumar Wholesale'$$);

\echo '--- W12 the old bill still shows the type it was made under'
select customer_name, customer_type from bills where customer_name = 'Kumar Wholesale';

\echo '--- W13 owner restores the type'
select pg_temp.rows_changed($$update customer_types set active = true where code = 'WHOLESALE'$$) as restored;

\echo '--- W14 must fail: removing Retail (the walk-in customer uses it)'
select pg_temp.expect_fail($$update customer_types set active = false where code = 'RETAIL'$$);

\echo '--- W15 owner edits a customer (phone, credit) and name is unique per type'
select pg_temp.rows_changed($$update customers set phone = '9000011111', credit_allowed = true where name = 'Kumar Wholesale'$$) as edited;
select pg_temp.expect_fail($$update customers set name = 'verma agency' where name = 'Kumar Wholesale'$$);

\echo '--- W16 cancel keeps the billed-by name; admin cannot change it'
select status, billed_by_name from cancel_bill((select id from bills where customer_name = 'Kumar Wholesale'), 'test cancel');
reset role;
select pg_temp.expect_fail($$update bills set billed_by_name = 'Someone else' where customer_name = 'Kumar Wholesale'$$);
