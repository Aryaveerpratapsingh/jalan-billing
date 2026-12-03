\set ON_ERROR_STOP 1
\pset footer off
insert into auth.users values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333');
insert into public.profiles (id, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'Counter Staff', 'staff'),
  ('22222222-2222-2222-2222-222222222222', 'CMA', 'cma'),
  ('33333333-3333-3333-3333-333333333333', 'Owner', 'owner');

create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: it was allowed -> ' || sql;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

\echo '--- V1 must fail: old create_bill is switched off'
select pg_temp.expect_fail($$select create_bill(1, 'CASH', '[{"product_id":1,"qty":1}]')$$);

\echo '--- V2 walk-in cash customer, 2 x Sattu 500g (62) + 1 x Besan 1kg (110) = 234, discount 10 (4.3%, within 5%) -> total 224'
select bill_no, customer_name, customer_type, subtotal, discount, total from create_bill_v2(1, 'CASH', '[{"product_id":4,"qty":2},{"product_id":1,"qty":1}]', 'counter-1', 10, 'regular buyer');

\echo '--- V3 must fail: staff discount 12 on 234 (5.1%) is above 5%'
select pg_temp.expect_fail($$select create_bill_v2(1, 'CASH', '[{"product_id":4,"qty":2},{"product_id":1,"qty":1}]', null, 12)$$);

\echo '--- V4 must fail: negative discount'
select pg_temp.expect_fail($$select create_bill_v2(1, 'CASH', '[{"product_id":1,"qty":1}]', null, -5)$$);

\echo '--- V5 new walk-in name typed by staff -> new RETAIL customer, approved automatically'
select bill_no, customer_name, customer_type, total from create_bill_v2(null, 'UPI', '[{"product_id":1,"qty":1}]', null, 0, null, '  Ramesh   Kumar ', null, '9876500000');
select name, phone, customer_type, approved, credit_allowed from customers where name = 'Ramesh Kumar';

\echo '--- V6 same name again (different case) reuses the same customer, no duplicate'
select customer_name from create_bill_v2(null, 'CASH', '[{"product_id":2,"qty":1}]', null, 0, null, 'ramesh kumar');
select count(*) as ramesh_records from customers where lower(name) = 'ramesh kumar';

\echo '--- V7 staff types a NEW DISTRIBUTOR: bill goes through at distributor rate (96.80), customer flagged approved=false'
select customer_name, customer_type, total from create_bill_v2(null, 'CASH', '[{"product_id":1,"qty":1}]', null, 0, null, 'Verma Agency', 'DISTRIBUTOR');
select name, customer_type, approved, credit_allowed from customers where name = 'Verma Agency';

\echo '--- V8 must fail: udhaar for the new unapproved distributor'
select pg_temp.expect_fail($$select create_bill_v2((select id from customers where name='Verma Agency'), 'UDHAAR', '[{"product_id":1,"qty":1}]')$$);

\echo '--- V9 must fail: discount bigger than the bill'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select pg_temp.expect_fail($$select create_bill_v2(1, 'CASH', '[{"product_id":1,"qty":1}]', null, 500)$$);

\echo '--- V10 owner can give 20% (22 on 110)'
select customer_name, subtotal, discount, total from create_bill_v2(1, 'CASH', '[{"product_id":1,"qty":1}]', null, 22, 'festival offer');

\echo '--- V11 must fail: staff cannot approve a customer or edit settings directly'
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
update customers set approved = true where name = 'Verma Agency';
select approved as verma_still_unapproved_after_staff_try from customers where name = 'Verma Agency';
update settings set num_value = 50 where key = 'max_staff_discount_pct';
select num_value as staff_limit_unchanged from settings where key = 'max_staff_discount_pct';

\echo '--- V12 CMA approves Verma and allows credit; now udhaar works'
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
update customers set approved = true, credit_allowed = true where name = 'Verma Agency';
select customer_name, payment_mode, total from create_bill_v2((select id from customers where name='Verma Agency'), 'UDHAAR', '[{"product_id":1,"qty":2}]');

\echo '--- V13 frequent buyers list: Ramesh (2 bills) and Cash customer rank by bills in last 90 days'
select name, customer_type, approved, bills_90d from customer_list order by bills_90d desc, name limit 4;

\echo '--- V14 owner changes staff limit to 2%'
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
update settings set num_value = 2 where key = 'max_staff_discount_pct';
select num_value as new_staff_limit from settings where key = 'max_staff_discount_pct';
reset role;

\echo '--- V15 must fail: admin editing a bill discount'
select pg_temp.expect_fail($$update bills set discount = 0 where discount > 0$$);

\echo '--- V16 every bill: total = subtotal - discount, and has a customer name'
select count(*) as bills, count(*) filter (where total = subtotal - discount) as totals_ok,
       count(*) filter (where customer_name is not null) as names_ok from bills;
