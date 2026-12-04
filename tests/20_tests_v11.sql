-- v11: per-product GST switch
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', (select id::text from profiles where role = 'owner' and active limit 1), false) \g /dev/null
update settings set text_value = 'ADD' where key = 'gst_mode';
create temp table t_p as select public.save_product(null, '{"name":"Gst Test","pack_size":"1 kg","gst_rate":"5","gst_on":false}', '{"RETAIL":"100"}') as id;
select 'saved with GST off' as test, (select not gst_on and gst_rate = 5 from products where id = (select id from t_p)) as ok;
create temp table t_b as select (public.create_bill_v3((select id from customers where customer_type = 'RETAIL' and active limit 1), 'CASH',
  jsonb_build_array(jsonb_build_object('product_id', (select id from t_p), 'qty', 2)))).*;
select 'GST off -> 0% on the bill' as test, (select gst_amount = 0 and total = 200 from t_b) and (select gst_rate = 0 from bill_items where bill_id = (select id from t_b)) as ok;
select public.save_product((select id from t_p), '{"name":"Gst Test","pack_size":"1 kg","gst_rate":"5","gst_on":true}', '{}') \g /dev/null
create temp table t_c as select (public.create_bill_v3((select id from customers where customer_type = 'RETAIL' and active limit 1), 'CASH',
  jsonb_build_array(jsonb_build_object('product_id', (select id from t_p), 'qty', 2)))).*;
select 'GST on -> 5% added' as test, (select gst_amount = 10 and total = 210 from t_c) as ok;
select 'switch logged' as test, exists (select 1 from product_changes where product_id = (select id from t_p) and field = 'GST charged' and new_value = 'yes') as ok;
select 'leaving gst_on out keeps it' as test, true as ok;
select public.save_product((select id from t_p), '{"name":"Gst Test","pack_size":"1 kg","gst_rate":"5"}', '{}') \g /dev/null
select 'kept on' as test, (select gst_on from products where id = (select id from t_p)) as ok;
