-- v9: GST on bills (CMA, 4 Dec 2026)
-- Each product has its own GST %, set and locked by Admins (rates permission) from the phone app.
-- Shop setting gst_mode:  ADD  = rates are before GST, GST is added at the end (CMA's way, default)
--                         INCL = rates already include GST, the bill shows the GST inside them
--                         OFF  = no GST on bills
-- Bill shows: subtotal, discount, taxable value, CGST + SGST (half each, Jharkhand intra-state), round-off, total.
-- A whole-bill discount is spread over the lines before GST (GST is on the discounted value).

alter table public.products add column if not exists gst_rate numeric(5,2);
alter table public.products add column if not exists hsn_code text;
alter table public.products drop constraint if exists products_gst_rate_ok;
alter table public.products add constraint products_gst_rate_ok check (gst_rate is null or (gst_rate >= 0 and gst_rate <= 28));

alter table public.bills add column if not exists taxable    numeric(14,2);
alter table public.bills add column if not exists gst_amount numeric(14,2) not null default 0;
alter table public.bills add column if not exists round_off  numeric(6,2)  not null default 0;
alter table public.bills add column if not exists gst_mode   text not null default 'OFF';

alter table public.bill_items add column if not exists gst_rate   numeric(5,2)  not null default 0;
alter table public.bill_items add column if not exists taxable    numeric(14,2);
alter table public.bill_items add column if not exists gst_amount numeric(14,2) not null default 0;
alter table public.bill_items add column if not exists hsn_code   text;

-- the total must still add up exactly
alter table public.bills drop constraint if exists bills_total_matches;
alter table public.bills add constraint bills_total_matches
  check (subtotal is null or total = subtotal - discount + case when gst_mode = 'ADD' then gst_amount else 0 end + round_off);

-- the GST figures on a bill can never be changed later (only ACTIVE -> CANCELLED is allowed)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.guard_bill_update()'::regprocedure);
  d := replace(d, 'and new.discount = old.discount', 'and new.discount = old.discount
     and new.gst_amount = old.gst_amount and new.round_off = old.round_off and new.gst_mode = old.gst_mode
     and new.taxable is not distinct from old.taxable');
  if position('new.gst_amount = old.gst_amount' in d) = 0 then raise exception 'bill guard not updated'; end if;
  execute d;
end $$;

insert into public.settings (key, text_value) values ('gst_mode', 'ADD') on conflict (key) do nothing;
insert into public.settings (key, num_value) values ('round_bills', 1) on conflict (key) do nothing;

-- Who changed a product's GST %, HSN, name or pack, and when
create table if not exists public.product_changes (
  id          bigint generated always as identity primary key,
  product_id  bigint not null references public.products(id),
  field       text not null,
  old_value   text,
  new_value   text,
  changed_by  uuid default auth.uid(),
  by_name     text,
  at          timestamptz not null default now()
);
alter table public.product_changes enable row level security;
drop policy if exists "rates perm reads product changes" on public.product_changes;
create policy "rates perm reads product changes" on public.product_changes for select to authenticated
  using (public.has_perm('rates') or public.has_perm('reports'));

create or replace function public.log_product_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- (by_name filled below)
  if new.gst_rate is distinct from old.gst_rate then
    insert into product_changes (product_id, field, old_value, new_value) values (new.id, 'GST %', old.gst_rate::text, new.gst_rate::text);
  end if;
  if new.hsn_code is distinct from old.hsn_code then
    insert into product_changes (product_id, field, old_value, new_value) values (new.id, 'HSN', old.hsn_code, new.hsn_code);
  end if;
  if new.name is distinct from old.name or new.pack_size is distinct from old.pack_size then
    insert into product_changes (product_id, field, old_value, new_value)
    values (new.id, 'Name / pack', old.name || ' ' || old.pack_size, new.name || ' ' || new.pack_size);
  end if;
  if new.active is distinct from old.active then
    insert into product_changes (product_id, field, old_value, new_value) values (new.id, 'Active', old.active::text, new.active::text);
  end if;
  update product_changes set by_name = (select full_name from profiles where id = auth.uid())
   where product_id = new.id and by_name is null and at = now();
  return new;
end $$;
drop trigger if exists products_log_change on public.products;
create trigger products_log_change after update on public.products for each row execute function public.log_product_change();

-- Teach the billing function GST (edits the live function text, so earlier fixes stay)
do $$
declare d text; o text; fn regprocedure := 'public.create_bill_v3(bigint,text,jsonb,text,numeric,text,text,text,text,text,timestamptz)'::regprocedure;
  procedure_step text;
begin
  d := pg_get_functiondef(fn); o := d;

  d := replace(d, E'  v_subtotal numeric   := 0;\n',
E'  v_subtotal numeric   := 0;\n  v_gsts     numeric[] := ''{}'';\n  v_hsns     text[]    := ''{}'';\n  v_txs      numeric[] := ''{}'';\n  v_gxs      numeric[] := ''{}'';\n  v_mode     text;\n  v_round    boolean;\n  v_net      numeric;\n  v_g        numeric;\n  v_gst      numeric := 0;\n  v_taxable  numeric := 0;\n  v_gross    numeric;\n  v_roff     numeric := 0;\n  v_total    numeric;\n  v_left     numeric;\n');

  d := replace(d, E'    v_rates := v_rates || v_rate;\n',
E'    v_rates := v_rates || v_rate;\n    v_gsts  := v_gsts  || coalesce((select gst_rate from products where id = v_pid), 0);\n    v_hsns  := v_hsns  || (select hsn_code from products where id = v_pid);\n');

  -- GST block goes right before the credit-limit check, which then uses the real total
  d := replace(d, E'  if p_payment_mode = ''UDHAAR'' and v_cust.credit_limit is not null',
E'  -- GST: spread the discount over the lines, then tax each line at its product''s rate\n'
'  select coalesce((select text_value from settings where key = ''gst_mode''), ''OFF'') into v_mode;\n'
'  if v_mode not in (''ADD'', ''INCL'', ''OFF'') then v_mode := ''OFF''; end if;\n'
'  select coalesce((select num_value from settings where key = ''round_bills''), 1) = 1 into v_round;\n'
'  v_left := v_subtotal - v_disc;\n'
'  for i in 1 .. array_length(v_pids, 1) loop\n'
'    if i = array_length(v_pids, 1) then v_net := v_left;\n'
'    elsif v_subtotal > 0 then v_net := round(round(v_qtys[i] * v_rates[i], 2) * (v_subtotal - v_disc) / v_subtotal, 2); v_left := v_left - v_net;\n'
'    else v_net := 0; end if;\n'
'    if v_mode = ''OFF'' then v_gsts[i] := 0; end if;\n'
'    if v_mode = ''INCL'' then v_g := round(v_net - v_net / (1 + v_gsts[i] / 100), 2);\n'
'    else v_g := round(v_net * v_gsts[i] / 100, 2); end if;\n'
'    v_gxs := v_gxs || v_g;\n'
'    v_txs := v_txs || (case when v_mode = ''INCL'' then v_net - v_g else v_net end);\n'
'    v_gst := v_gst + v_g;\n'
'    v_taxable := v_taxable + (case when v_mode = ''INCL'' then v_net - v_g else v_net end);\n'
'  end loop;\n'
'  v_gross := v_subtotal - v_disc + (case when v_mode = ''ADD'' then v_gst else 0 end);\n'
'  if v_round then v_roff := round(v_gross) - v_gross; end if;\n'
'  v_total := v_gross + v_roff;\n\n'
'  if p_payment_mode = ''UDHAAR'' and v_cust.credit_limit is not null');

  d := replace(d, E'coalesce(v_balance, 0) + (v_subtotal - v_disc) > v_cust.credit_limit', E'coalesce(v_balance, 0) + v_total > v_cust.credit_limit');

  d := replace(d, E'created_by, billed_by_name, device, client_ref, offline_at)\n',
                  E'created_by, billed_by_name, device, client_ref, offline_at,\n                     taxable, gst_amount, round_off, gst_mode)\n');
  d := replace(d, E'          v_subtotal - v_disc, auth.uid(),\n', E'          v_total, auth.uid(),\n');
  d := replace(d, E'          p_client_ref, p_offline_at)\n  returning * into v_bill;',
                  E'          p_client_ref, p_offline_at,\n          v_taxable, v_gst, v_roff, v_mode)\n  returning * into v_bill;');

  d := replace(d, E'    insert into bill_items (bill_id, product_id, qty, rate)\n    values (v_bill.id, v_pids[i], v_qtys[i], v_rates[i]);',
                  E'    insert into bill_items (bill_id, product_id, qty, rate, gst_rate, taxable, gst_amount, hsn_code)\n    values (v_bill.id, v_pids[i], v_qtys[i], v_rates[i], v_gsts[i], v_txs[i], v_gxs[i], v_hsns[i]);');

  -- every edit must have landed
  foreach procedure_step in array array['v_gsts     numeric', 'v_gsts  := v_gsts', 'v_gross := v_subtotal', '+ v_total > v_cust.credit_limit',
                                        'taxable, gst_amount, round_off, gst_mode)', E'          v_total, auth.uid()', 'v_taxable, v_gst, v_roff, v_mode)',
                                        'v_gsts[i], v_txs[i], v_gxs[i], v_hsns[i]'] loop
    if position(procedure_step in d) = 0 then raise exception 'GST edit did not apply: %', procedure_step; end if;
  end loop;
  execute d;
end $$;
