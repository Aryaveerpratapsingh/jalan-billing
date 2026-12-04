-- v11 (4 Dec 2026, Titu): GST on/off per product; rates are before GST (gst_mode stays ADD).
-- gst_on = false -> that product's bill lines carry 0% GST (its GST % is kept for when it is switched back on).
-- Out of stock is worked out from stock in the app (no flag to remember): staff can't bill a product at 0 stock,
-- an Admin can (with a warning); it becomes available again as soon as stock is entered.
alter table public.products add column if not exists gst_on boolean not null default true;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.create_bill_v3(bigint,text,jsonb,text,numeric,text,text,text,text,text,timestamptz)'::regprocedure);
  d := replace(d, 'coalesce((select gst_rate from products where id = v_pid), 0)', 'coalesce((select case when gst_on then gst_rate end from products where id = v_pid), 0)');
  if position('case when gst_on then gst_rate end' in d) = 0 then raise exception 'billing GST switch not applied'; end if;
  execute d;
end $$;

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
  v_gst_on boolean := (p_product ->> 'gst_on')::boolean;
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
    insert into products (name, pack_size, unit, category, pack_per_carton, barcode, gst_rate, hsn_code, active, gst_on)
    values (v_name, v_pack, v_unit, v_cat, v_ppc, v_bar, v_gst, v_hsn, coalesce((p_product ->> 'active')::boolean, true), coalesce(v_gst_on, true))
    returning id into v_id;
  else
    update products set name = v_name, pack_size = v_pack, unit = v_unit, category = v_cat, pack_per_carton = v_ppc,
                        barcode = v_bar, gst_rate = v_gst, hsn_code = v_hsn, gst_on = coalesce(v_gst_on, gst_on),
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


do $$
declare d text;
begin
  d := pg_get_functiondef('public.log_product_change()'::regprocedure);
  d := replace(d, '  if new.hsn_code is distinct from old.hsn_code then', '  if new.gst_on is distinct from old.gst_on then
    insert into product_changes (product_id, field, old_value, new_value) values (new.id, ''GST charged'', case when old.gst_on then ''yes'' else ''no'' end, case when new.gst_on then ''yes'' else ''no'' end);
  end if;
  if new.hsn_code is distinct from old.hsn_code then');
  if position('GST charged' in d) = 0 then raise exception 'change log not updated'; end if;
  execute d;
end $$;

update public.settings set text_value = 'ADD' where key = 'gst_mode';
