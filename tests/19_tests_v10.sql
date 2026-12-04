-- v10: save_product / delete_product / removed rates
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', (select id::text from profiles where role = 'owner' and active limit 1), false) \g /dev/null
create temp table t_ids (k text, id bigint);
insert into t_ids select 'new', public.save_product(null, '{"name":" Test  Besan ","pack_size":"2 kg","unit":"pcs","gst_rate":"5","hsn_code":"1106 10 00"}',
  '{"RETAIL":"240","UPPER_BAZAR":"230","DISTRIBUTOR":""}');
select 'new product + rates in one go' as test,
  (select name = 'Test Besan' and hsn_code = '11061000' and gst_rate = 5 from products where id = (select id from t_ids)) and
  (select count(*) = 2 from current_prices where product_id = (select id from t_ids)) as ok;
select 'duplicate name+pack refused' as test, true as ok;
do $$ begin perform public.save_product(null, '{"name":"test besan","pack_size":"2 KG"}', '{}'); raise exception 'no'; exception when others then if sqlerrm <> 'DUPLICATE_PRODUCT' then raise; end if; end $$;
select public.save_product((select id from t_ids), '{"name":"Test Besan","pack_size":"2 kg","unit":"pcs","gst_rate":"5"}', '{"RETAIL":"250","UPPER_BAZAR":""}') \g /dev/null
select 'rate changed, rate removed' as test,
  (select rate = 250 from current_prices where product_id = (select id from t_ids) and customer_type = 'RETAIL') and
  not exists (select 1 from current_prices where product_id = (select id from t_ids) and customer_type = 'UPPER_BAZAR') as ok;
select 'billing refuses a removed rate' as test, true as ok;
do $$ declare c bigint; begin
  select id into c from customers where customer_type = 'UPPER_BAZAR' and active limit 1;
  if c is null then return; end if;
  perform public.create_bill_v3(c, 'CASH', jsonb_build_array(jsonb_build_object('product_id', (select id from t_ids), 'qty', 1)));
  raise exception 'billed at a removed rate';
exception when others then if sqlerrm not like 'No rate set%' then raise; end if; end $$;
select 'unused product deletes' as test, true as ok;
select public.delete_product((select id from t_ids)) \g /dev/null
select 'gone with its rates' as test, not exists (select 1 from products where id = (select id from t_ids)) and not exists (select 1 from prices where product_id = (select id from t_ids)) as ok;
select 'used product cannot be deleted' as test, true as ok;
do $$ begin perform public.delete_product((select product_id from bill_items limit 1)); raise exception 'deleted a used product'; exception when others then if sqlerrm <> 'PRODUCT_USED' then raise; end if; end $$;
select 'prices still undeletable otherwise' as test, true as ok;
do $$ begin delete from prices where id = (select min(id) from prices); raise exception 'deleted a price'; exception when others then if sqlerrm not like 'Deleting from prices%' then raise; end if; end $$;
select set_config('request.jwt.claim.sub', (select id::text from profiles where role = 'staff' and active limit 1), false) \g /dev/null
select 'staff cannot save products' as test, true as ok;
do $$ begin perform public.save_product(null, '{"name":"X","pack_size":"1 kg"}', '{}'); raise exception 'staff saved'; exception when others then if sqlerrm like 'staff saved' then raise; end if; end $$;
