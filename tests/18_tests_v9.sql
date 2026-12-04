-- v9: GST on bills
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', (select id::text from profiles where role = 'owner' and active limit 1), false) \g /dev/null
update products set gst_rate = 5 where id = 1;
update products set gst_rate = 18 where id = 2;
update settings set num_value = 1 where key = 'round_bills';

-- ADD mode: rates before GST
update settings set text_value = 'ADD' where key = 'gst_mode';
create temp table t1 as select (public.create_bill_v3(1, 'CASH', '[{"product_id":1,"qty":2},{"product_id":2,"qty":1}]'::jsonb, null, 10)).*;
select 'ADD: gst added on discounted value' as test,
  (select gst_amount = round((select sum(gst_amount) from bill_items where bill_id = t1.id), 2)
      and taxable = subtotal - discount
      and total = round(subtotal - discount + gst_amount)
      and abs(round_off) < 0.5 and gst_mode = 'ADD' from t1) as ok;
select 'ADD: line rates copied' as test, (select array_agg(gst_rate order by id) = array[5, 18]::numeric[] from bill_items where bill_id = (select id from t1)) as ok;

-- INCL mode: rates include GST, total unchanged
update settings set text_value = 'INCL' where key = 'gst_mode';
create temp table t2 as select (public.create_bill_v3(1, 'CASH', '[{"product_id":1,"qty":3}]'::jsonb)).*;
select 'INCL: total = subtotal (rounded), gst inside' as test,
  (select total = round(subtotal) and taxable + gst_amount = subtotal and gst_amount > 0 from t2) as ok;

-- OFF mode
update settings set text_value = 'OFF' where key = 'gst_mode';
create temp table t3 as select (public.create_bill_v3(1, 'CASH', '[{"product_id":1,"qty":1}]'::jsonb)).*;
select 'OFF: no gst' as test, (select gst_amount = 0 and total = round(subtotal) from t3) as ok;

-- GST change is logged; staff cannot change it
select 'GST change logged' as test, exists (select 1 from product_changes where product_id = 1 and field = 'GST %' and new_value = '5.00') as ok;
select set_config('request.jwt.claim.sub', (select id::text from profiles where role = 'staff' and active limit 1), false) \g /dev/null
set role authenticated;
update products set gst_rate = 0 where id = 1;
reset role;
select 'staff cannot change GST' as test, (select gst_rate = 5 from products where id = 1) as ok;
update settings set text_value = 'ADD' where key = 'gst_mode';

select 'bill GST cannot be edited' as test, true as ok;
do $$ begin
  update bills set gst_amount = gst_amount + 1, status = 'CANCELLED' where id = (select max(id) from bills);
  raise exception 'should not get here';
exception when others then
  if sqlerrm not like 'Bills cannot be edited%' then raise; end if;
end $$;
