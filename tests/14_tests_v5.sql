\set ON_ERROR_STOP 1
\pset footer off
-- Runs after 13_tests_v4.sql with 07 applied (1111 staff, 2222 CMA, 3333 owner)
create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: it was allowed -> ' || sql;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.ok(sql text) returns text language plpgsql as $$
begin execute sql; return 'PASS (allowed)';
exception when others then return 'FAIL: blocked -> ' || sqlerrm; end $$;
create or replace function pg_temp.rows_changed(sql text) returns text language plpgsql as $$
declare n int; begin execute sql; get diagnostics n = row_count; return case when n = 0 then 'PASS (0 rows changed)' else 'FAIL: ' || n || ' rows changed' end;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.as_(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
\set S '11111111-1111-1111-1111-111111111111'
\set C '22222222-2222-2222-2222-222222222222'
\set O '33333333-3333-3333-3333-333333333333'
\set N '55555555-5555-5555-5555-555555555555'

\echo '--- Y0 a new self-made account (what the sign-up server function does)'
insert into auth.users (id, email) values (:'N', 'ramesh@test.in');
insert into profiles (id, full_name, role, active, pending, username, email) values (:'N', 'Ramesh', null, false, true, 'ramesh', 'ramesh@test.in');

set role authenticated;
\echo '--- Y1 default roles'
select pg_temp.as_(:'S'); select has_perm('bill_new') as staff_bill, has_perm('returns') as staff_returns, has_perm('users') as staff_users;
select pg_temp.as_(:'C'); select has_perm('returns') as cma_returns, has_perm('users') as cma_users, has_perm('settings') as cma_settings;
select pg_temp.as_(:'O'); select has_perm('users') as owner_users, has_perm('anything_new') as owner_anything;
select my_access()->>'username' as me, jsonb_array_length(my_access()->'permissions') as owner_perm_count;

\echo '--- Y2 waiting account can do nothing'
select pg_temp.as_(:'N');
select my_access()->>'pending' as pending, my_access()->'permissions' as perms;
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$);
select count(*) as bills_ramesh_sees from bills;
select count(*) as profiles_ramesh_sees from profiles;

\echo '--- Y3 staff / CMA cannot see or approve accounts'
select pg_temp.as_(:'S');
select count(*) as profiles_staff_sees from profiles;
select pg_temp.expect_fail($$select * from list_users()$$);
select pg_temp.expect_fail($$select approve_user('55555555-5555-5555-5555-555555555555', 'staff')$$);
select count(*) as staff_sees_signup_code from settings where key = 'signup_code';
select pg_temp.as_(:'C');
select pg_temp.expect_fail($$select approve_user('55555555-5555-5555-5555-555555555555', 'staff')$$);

\echo '--- Y4 owner sees the alert, the list and the sign-up code, then approves'
select pg_temp.as_(:'O');
select reopen_day(today_ist());
select kind, title, detail from owner_alerts where kind = 'NEW_ACCOUNT';
select username, role, active, pending from list_users() order by username;
select count(*) as owner_sees_signup_code from settings where key = 'signup_code';
select pg_temp.expect_fail($$select set_user_role('55555555-5555-5555-5555-555555555555', 'staff')$$) as role_before_approve;
select approve_user(:'N', 'staff');
select pg_temp.as_(:'N');
select pg_temp.ok($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$) as ramesh_bills_now;
select pg_temp.expect_fail($$select set_rate(2, 'RETAIL', 70)$$) as ramesh_rates;

\echo '--- Y5 owner makes a custom role and gives it to Ramesh'
select pg_temp.as_(:'C');
select pg_temp.expect_fail($$select save_role('', 'Senior counter', '', array['bill_new','rates'], true)$$) as cma_makes_role;
select pg_temp.as_(:'O');
select pg_temp.expect_fail($$select save_role('owner', 'Owner', '', array['bill_new'], true)$$) as edit_owner_role;
select pg_temp.expect_fail($$select save_role('', 'Bad', '', array['fly'], true)$$) as unknown_perm;
select code, permissions from save_role('', 'Senior counter', 'वरिष्ठ काउंटर', array['bill_new','bills_view','rates','rates'], true);
select set_user_role(:'N', 'senior_counter');
select pg_temp.as_(:'N');
select pg_temp.ok($$select set_rate(2, 'RETAIL', 70)$$) as ramesh_rates_now;
select pg_temp.expect_fail($$select stock_in(2, 5, 'x')$$) as ramesh_stock_in;

\echo '--- Y6 taking a permission away works at once'
select pg_temp.as_(:'O');
select code from save_role('senior_counter', 'Senior counter', 'वरिष्ठ काउंटर', array['bills_view','rates'], true);
select pg_temp.as_(:'N');
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":1}]')$$) as ramesh_bill_after;

\echo '--- Y7 discount permission'
select pg_temp.as_(:'S');
select pg_temp.expect_fail($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":10}]', null, 60)$$) as staff_big_discount;
select pg_temp.as_(:'O');
select code from save_role('staff', 'Counter staff', 'काउंटर स्टाफ', array['bill_new','bills_view','stock_in','damage','credit','salesman','close_day','discount_over'], true);
select pg_temp.as_(:'S');
select pg_temp.ok($$select create_bill_v3(1, 'CASH', '[{"product_id":2,"qty":10}]', null, 60)$$) as staff_big_discount_now;

\echo '--- Y8 safety locks'
select pg_temp.as_(:'O');
select pg_temp.expect_fail($$select set_user_role('33333333-3333-3333-3333-333333333333', 'staff')$$) as own_role;
select pg_temp.expect_fail($$select set_user_active('33333333-3333-3333-3333-333333333333', false)$$) as disable_self;
select pg_temp.expect_fail($$select save_role('senior_counter', 'Senior counter', '', array['rates'], false)$$) as remove_used_role;
select pg_temp.expect_fail($$select update_user('55555555-5555-5555-5555-555555555555', 'Ramesh', 'titu', null)$$) as taken_username;
select pg_temp.expect_fail($$select update_user('55555555-5555-5555-5555-555555555555', 'Ramesh', 'Ra mesh!', null)$$) as bad_username;
select pg_temp.ok($$select update_user('55555555-5555-5555-5555-555555555555', 'Ramesh Kumar', 'ramesh.k', '9999999999')$$) as rename_ok;
-- give CMA the users permission: can manage staff but not the owner
select code from save_role('cma', 'CMA', 'सीएमए', array['bill_new','bills_view','returns','users'], true);
select pg_temp.as_(:'C');
select pg_temp.ok($$select set_user_active('55555555-5555-5555-5555-555555555555', false)$$) as cma_disables_ramesh;
select pg_temp.expect_fail($$select set_user_active('33333333-3333-3333-3333-333333333333', false)$$) as cma_disables_owner;
select pg_temp.expect_fail($$select set_user_role('11111111-1111-1111-1111-111111111111', 'owner')$$) as cma_makes_owner;
select pg_temp.as_(:'N');
select my_access()->>'active' as ramesh_active, my_access()->'permissions' as ramesh_perms;
select pg_temp.expect_fail($$select set_rate(2, 'RETAIL', 71)$$) as disabled_ramesh_rates;

\echo '--- Y9 history of account changes, cannot be edited'
select pg_temp.as_(:'O');
select action, detail, by_name from account_changes order by id;
select pg_temp.rows_changed($$update account_changes set detail = 'x'$$) as edit_log;
select pg_temp.rows_changed($$delete from roles where code = 'senior_counter'$$) as delete_role;

\echo '--- Y10 the waiting / disabled person cannot touch tables directly'
select pg_temp.as_(:'N');
select pg_temp.expect_fail($$insert into products (name, pack_size) values ('x', '1kg')$$) as insert_product;
select pg_temp.rows_changed($$update profiles set role = 'owner', active = true where id = auth.uid()$$) as self_promote;
select role, active from profiles where id = :'N';
reset role;
