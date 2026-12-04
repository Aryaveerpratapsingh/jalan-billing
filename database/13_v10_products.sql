-- v10: easy products & rates (CMA feedback, 4 Dec 2026)
-- * save_product: one form saves the product AND its rate for every customer type together
-- * an empty rate = "not sold to this customer type" (stored as a 0 rate; billing refuses it, rate lists hide it)
-- * delete_product: really deletes a product that was never used (no bills, stock, trips, schemes, returns);
--   a used product can only be stopped (active = false) — its history must stay for the accounts
-- * product_usage: how many bills / stock entries each product has (the app shows Delete only when it is 0)

-- 0 now means "not sold to this type"; the history of rates stays (append-only)
alter table public.prices drop constraint if exists prices_rate_check;
alter table public.prices add constraint prices_rate_check check (rate >= 0);

create or replace view public.current_prices with (security_invoker = true) as
select product_id, customer_type, rate, effective_from from (
  select distinct on (product_id, customer_type) product_id, customer_type, rate, effective_from
    from public.prices where effective_from <= now()
   order by product_id, customer_type, effective_from desc) x
where rate > 0;

-- billing must never sell at a removed (0) rate
do $$
declare d text;
begin
  d := pg_get_functiondef('public.create_bill_v3(bigint,text,jsonb,text,numeric,text,text,text,text,text,timestamptz)'::regprocedure);
  d := replace(d, E'    if v_rate is null then\n      raise exception ''No rate set', E'    if v_rate is null or v_rate = 0 then\n      raise exception ''No rate set');
  if position('v_rate is null or v_rate = 0' in d) = 0 then raise exception 'billing rate check not updated'; end if;
  execute d;
end $$;

-- prices stay undeletable, except while deleting a never-used product
create or replace function public.guard_price_delete() returns trigger language plpgsql as $$
begin
  if current_setting('jalan.deleting_product', true) = old.product_id::text then return old; end if;
  raise exception 'Deleting from % is not allowed. Cancel the bill instead.', tg_table_name;
end $$;
drop trigger if exists prices_no_delete on public.prices;
create trigger prices_no_delete before delete on public.prices for each row execute function public.guard_price_delete();

create or replace function public.product_usage()
returns table (product_id bigint, uses bigint)
language sql stable security definer set search_path = public as $$
  select p.id,
         (select count(*) from bill_items where product_id = p.id)
       + (select count(*) from stock_moves where product_id = p.id)
       + (select count(*) from trip_moves where product_id = p.id)
       + (select count(*) from bill_returns where product_id = p.id)
       + (select count(*) from schemes where product_id = p.id or free_product_id = p.id)
    from products p
   where public.has_perm('rates');
$$;

create or replace function public.save_product(p_id bigint, p_product jsonb, p_rates jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_id    bigint := p_id;
  v_name  text := regexp_replace(trim(coalesce(p_product ->> 'name', '')), '\s+', ' ', 'g');
  v_pack  text := regexp_replace(trim(coalesce(p_product ->> 'pack_size', '')), '\s+', ' ', 'g');
  v_unit  text := coalesce(nullif(p_product ->> 'unit', ''), 'pcs');
  v_gst   numeric := nullif(p_product ->> 'gst_rate', '')::numeric;
  v_ppc   int := nullif(p_product ->> 'pack_per_carton', '')::int;
  v_bar   text := nullif(trim(coalesce(p_product ->> 'barcode', '')), '');
  v_hsn   text := nullif(regexp_replace(coalesce(p_product ->> 'hsn_code', ''), '\D', '', 'g'), '');
  v_cat   text := nullif(p_product ->> 'category', '');
  k       text;
  v_new   numeric;
  v_cur   numeric;
begin
  if not public.has_perm('rates') then perform public.deny('rates'); end if;
  if v_name = '' then raise exception 'Type the product name'; end if;
  if v_pack = '' then raise exception 'Type the pack size (for example 1 kg)'; end if;
  if v_unit not in ('pcs', 'bag', 'kg') then raise exception 'Sold as must be pack, bag or kg'; end if;
  if v_gst is not null and (v_gst < 0 or v_gst > 28) then raise exception 'GST %% must be between 0 and 28'; end if;
  if v_ppc is not null and v_ppc < 2 then v_ppc := null; end if;
  if exists (select 1 from products where lower(name) = lower(v_name) and lower(pack_size) = lower(v_pack) and id is distinct from v_id) then
    raise exception 'DUPLICATE_PRODUCT';
  end if;

  if v_id is null then
    insert into products (name, pack_size, unit, category, pack_per_carton, barcode, gst_rate, hsn_code, active)
    values (v_name, v_pack, v_unit, v_cat, v_ppc, v_bar, v_gst, v_hsn, coalesce((p_product ->> 'active')::boolean, true))
    returning id into v_id;
  else
    update products set name = v_name, pack_size = v_pack, unit = v_unit, category = v_cat, pack_per_carton = v_ppc,
                        barcode = v_bar, gst_rate = v_gst, hsn_code = v_hsn,
                        active = coalesce((p_product ->> 'active')::boolean, active)
     where id = v_id;
    if not found then raise exception 'Product not found'; end if;
  end if;

  -- rates: a number = the rate; empty = not sold to this type
  for k in select jsonb_object_keys(coalesce(p_rates, '{}'::jsonb)) loop
    if not exists (select 1 from customer_types where code = k) then raise exception 'Unknown customer type %', k; end if;
    v_new := nullif(trim(coalesce(p_rates ->> k, '')), '')::numeric;
    if v_new is not null and v_new <= 0 then v_new := null; end if;
    if v_new is not null and v_new > 1000000 then raise exception 'Rate looks too high: %', v_new; end if;
    select rate into v_cur from current_prices where product_id = v_id and customer_type = k;
    if v_new is distinct from v_cur then
      insert into prices (product_id, customer_type, rate, set_by) values (v_id, k, coalesce(round(v_new, 2), 0), auth.uid());
    end if;
  end loop;
  return v_id;
end $$;

create or replace function public.delete_product(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_uses bigint;
begin
  if not public.has_perm('rates') then perform public.deny('rates'); end if;
  select uses into v_uses from public.product_usage() where product_id = p_id;
  if v_uses is null then raise exception 'Product not found'; end if;
  if v_uses > 0 then raise exception 'PRODUCT_USED'; end if;
  perform set_config('jalan.deleting_product', p_id::text, true);
  delete from prices where product_id = p_id;
  delete from product_changes where product_id = p_id;
  delete from products where id = p_id;
  perform set_config('jalan.deleting_product', '', true);
end $$;

revoke execute on function public.product_usage() from public, anon;
revoke execute on function public.save_product(bigint, jsonb, jsonb) from public, anon;
revoke execute on function public.delete_product(bigint) from public, anon;
grant execute on function public.product_usage() to authenticated;
grant execute on function public.save_product(bigint, jsonb, jsonb) to authenticated;
grant execute on function public.delete_product(bigint) to authenticated;
