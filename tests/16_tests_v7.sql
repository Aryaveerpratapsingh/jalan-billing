\set ON_ERROR_STOP 1
\pset footer off
-- Runs after 15_tests_v6.sql with 09 applied
create or replace function pg_temp.expect_fail(sql text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: it was allowed -> ' || sql;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.rows_changed(sql text) returns text language plpgsql as $$
declare n int; begin execute sql; get diagnostics n = row_count; return case when n = 0 then 'PASS (0 rows changed)' else 'FAIL: ' || n || ' rows changed' end;
exception when others then return 'PASS (blocked): ' || sqlerrm; end $$;
create or replace function pg_temp.as_(u text, sess text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, false),
         set_config('request.jwt.claims', json_build_object('sub', u, 'session_id', sess)::text, false) $$;
\set S '11111111-1111-1111-1111-111111111111'
\set O '33333333-3333-3333-3333-333333333333'

set role authenticated;
\echo '--- V1 owner insights'
select pg_temp.as_(:'O', 'bbbbbbbb-0000-0000-0000-000000000002');
select (i->>'today')::numeric > 0 as has_today, jsonb_array_length(i->'trend30') = 30 as trend30, jsonb_array_length(i->'mix30') > 0 as mix,
       (i->>'days_in_month')::int between 28 and 31 as dim, i ? 'last_mtd' as last_mtd, i ? 'target' as target from insights() i;
\echo '--- V2 activity feed'
select count(*) > 0 as feed_rows, bool_or(kind = 'BILL') as has_bill, bool_or(kind = 'CANCEL') as has_cancel, bool_or(kind = 'DAY_CLOSE') as has_close from activity_feed(200);
select (select count(*) from activity_feed(5)) = 5 as limit_ok;
\echo '--- V3 customer page + search'
select (c->'stats'->>'bills')::int > 0 as cust_bills, jsonb_array_length(c->'monthly') = 6 as six_months, c->'customer'->>'name' as name
  from customer_profile((select customer_id from bills where customer_id is not null and status = 'ACTIVE' limit 1)) c;
select pg_temp.expect_fail($$select customer_profile(999999)$$) as missing_customer;
select jsonb_array_length(s->'bills') > 0 as found_bills from search_all('JFM') s;
select jsonb_array_length(s->'bills') = 0 as short_query_empty from search_all('J') s;
select jsonb_array_length(s->'products') >= 0 as wildcard_safe from search_all('%_') s;
\echo '--- V4 my saved choices'
select update_my_prefs('{"home_cards":["sales","target"]}'::jsonb)->'home_cards' as saved;
select update_my_prefs('{"alerts":{"cancel":true}}'::jsonb) ? 'home_cards' as merged_keeps_old;
select pg_temp.expect_fail($$select update_my_prefs('[1,2]'::jsonb)$$) as not_object;
select my_access()->'prefs' ? 'alerts' as in_my_access;
select pg_temp.rows_changed($$update profiles set prefs = '{}' where id = auth.uid()$$) as direct_edit;
\echo '--- V5 staff off the POS: nothing'
select pg_temp.as_(:'S', 'cccccccc-0000-0000-0000-000000000009');
select pg_temp.expect_fail($$select insights()$$) as staff_insights;
select pg_temp.expect_fail($$select * from activity_feed()$$) as staff_feed;
select pg_temp.expect_fail($$select search_all('JFM')$$) as staff_search_off_pos;
select pg_temp.expect_fail($$select customer_profile(1)$$) as staff_customer;
reset role;
