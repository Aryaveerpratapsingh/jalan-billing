\set ON_ERROR_STOP 1
\pset footer off
-- Runs after 14_tests_v5.sql with 08 applied
create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: it was allowed -> ' || sql;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.ok(sql text) returns text language plpgsql as $$
begin execute sql; return 'PASS (allowed)';
exception when others then return 'FAIL: blocked -> ' || sqlerrm; end $$;
create or replace function pg_temp.as_(u text, sess text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, false),
         set_config('request.jwt.claims', json_build_object('sub', u, 'session_id', sess)::text, false) $$;
\set S '11111111-1111-1111-1111-111111111111'
\set C '22222222-2222-2222-2222-222222222222'
\set O '33333333-3333-3333-3333-333333333333'
\set SESS 'aaaaaaaa-0000-0000-0000-000000000001'
\set OSESS 'bbbbbbbb-0000-0000-0000-000000000002'

-- staff role was given discount_over in v5 tests; put it back to normal
select set_config('request.jwt.claim.sub', :'O', false);
\echo '--- Z0 roles: counter staff + cashier are POS-only'
select code, app_access from roles order by sort_order;

set role authenticated;
\echo '--- Z1 staff with NO POS: nothing at all'
select pg_temp.as_(:'S', :'SESS');
select my_role() as staff_role_off_pos, my_access()->>'wrong_app' as wrong_app, my_access()->'permissions' as perms;
select count(*) as bills_staff_sees_off_pos from bills;
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$) as bill_off_pos;

\echo '--- Z2 the server function registers a machine (pending) and a staff session on it'
reset role;
insert into pos_devices (name, token_hash, pair_code) values ('Counter 1', 'hash-1', '123456');
insert into pos_sessions (session_id, device_id, user_id) values (:'SESS', 1, :'S');
set role authenticated;
select pg_temp.as_(:'S', :'SESS');
select my_role() as staff_role_on_pending_pos;
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$) as bill_on_pending_pos;

\echo '--- Z3 owner (phone, no POS) approves the machine'
select pg_temp.as_(:'O', :'OSESS');
select my_role() as owner_role_on_phone;
select name, pair_code, status from list_devices();
select set_device(1, 'approved', 'Counter 1 (Upper Bazar)');
select pg_temp.as_(:'S', :'SESS');
select my_role() as staff_role_on_approved_pos, my_access()->>'on_pos' as on_pos;
select pg_temp.ok($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$) as bill_on_approved_pos;
select (count(*) > 0) as staff_reads_bills_on_pos from bills;
\echo '--- Z4 same staff, other session (phone) still blocked'
select pg_temp.as_(:'S', 'cccccccc-0000-0000-0000-000000000003');
select my_role() as staff_on_phone_again;
\echo '--- Z5 staff cannot use owner things even on the POS'
select pg_temp.as_(:'S', :'SESS');
select pg_temp.expect_fail($$select * from list_devices()$$) as staff_devices;
select pg_temp.expect_fail($$select dashboard()$$) as staff_dashboard;
select pg_temp.expect_fail($$select sales_report(today_ist() - 7, today_ist())$$) as staff_report;
select pg_temp.expect_fail($$select set_device(1, 'revoked')$$) as staff_revoke;

\echo '--- Z6 owner dashboard + report'
select pg_temp.as_(:'O', :'OSESS');
select (d->'sales'->>'bills')::int > 0 as has_bills, jsonb_array_length(d->'week') as week_days, d->'pending_devices' as pending_devices
  from dashboard() d;
select (r->'totals'->>'bills')::int > 0 as report_bills, jsonb_array_length(r->'by_product') > 0 as by_product,
       jsonb_array_length(r->'by_staff') > 0 as by_staff from sales_report(today_ist() - 30, today_ist()) r;
select pg_temp.expect_fail($$select sales_report(today_ist(), today_ist() - 1)$$) as bad_range;
\echo '--- Z7 CMA: reports yes, devices no (default)'
select pg_temp.as_(:'C', 'dddddddd-0000-0000-0000-000000000004');
select pg_temp.expect_fail($$select set_device(1, 'revoked')$$) as cma_revoke;

\echo '--- Z8 owner revokes the machine: staff loses access at once'
select pg_temp.as_(:'O', :'OSESS');
select set_device(1, 'revoked');
select pg_temp.as_(:'S', :'SESS');
select my_role() as staff_after_revoke;
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$) as bill_after_revoke;

\echo '--- Z9 roles with an app choice; only the owner'
select pg_temp.as_(:'O', :'OSESS');
select code, app_access from save_role('', 'Accountant', 'लेखाकार', array['reports','bills_view','backup'], true, 'admin');
select pg_temp.expect_fail($$select save_role('', 'X', '', array['reports'], true, 'tablet')$$) as bad_app;
select pg_temp.as_(:'C', 'dddddddd-0000-0000-0000-000000000004');
select pg_temp.expect_fail($$select save_role('', 'Y', '', array['reports'], true, 'admin')$$) as cma_role;

\echo '--- Z10 nobody can read the device secrets or sessions directly'
select pg_temp.expect_fail($$select * from pos_devices$$) as read_devices;
select pg_temp.expect_fail($$select * from pos_sessions$$) as read_sessions;
reset role;
