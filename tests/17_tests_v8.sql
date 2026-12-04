-- v8: daily bill numbers
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', (select id::text from profiles where role = 'owner' and active limit 1), false);
create temp table t_new as
select (public.create_bill_v3(1, 'CASH', '[{"product_id":1,"qty":1}]'::jsonb)) as r
union all select (public.create_bill_v3(1, 'CASH', '[{"product_id":1,"qty":2}]'::jsonb));
select 'daily format' as test, bool_and((r).bill_no ~ ('^JFM/' || to_char(public.today_ist(), 'DDMMYY') || '/\d{3}$')) as ok from t_new;
select 'starts at 001 and is consecutive' as test,
       (select array_agg(right(bill_no, 3) order by seq) = array['001','002'] from bills where bill_no like 'JFM/' || to_char(public.today_ist(), 'DDMMYY') || '/%') as ok;
select 'a third bill gets 003' as test, (public.create_bill_v3(1, 'UPI', '[{"product_id":1,"qty":1}]'::jsonb)).bill_no like '%/003' as ok;
select 'within GST 16 characters' as test, bool_and(length(bill_no) <= 16) as ok from bills where bill_no like 'JFM/______/%';
select 'old functions closed' as test, not has_function_privilege('authenticated', p.oid, 'execute') as ok
  from pg_proc p where p.proname in ('create_bill', 'create_bill_v2') limit 1;
