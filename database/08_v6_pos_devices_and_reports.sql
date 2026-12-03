-- =====================================================================
-- v6: two apps on one database
--   * Jalan POS (counter machine) and Jalan Admin (owners' phones)
--   * Each role says WHERE it may log in: POS only, phone only, or both
--   * A POS-only login (counter staff / cashier) only works through a POS
--     machine the owner approved. Checked by the database on every action,
--     so typing a staff password on a phone gives nothing, not even reading.
--   * Owner home dashboard + sales reports (new permissions: reports, devices)
-- =====================================================================

-- 1. Where each role may log in -----------------------------------------
alter table public.roles add column app_access text not null default 'both'
  check (app_access in ('pos', 'admin', 'both'));

create or replace function public.all_permissions()
returns text[] language sql immutable as $$
  select array['bill_new','bills_view','stock_in','damage','credit','salesman','close_day',
               'discount_over','credit_over','cancel_bill','returns','cancel_payment','reopen_day',
               'stock_adjust','rates','customers','schemes','salesmen_manage','settings','alerts',
               'backup','users','reports','devices']
$$;

do $$
begin
  update public.roles set app_access = 'pos' where code = 'staff';
  update public.roles set permissions = public.all_permissions() where code = 'owner';
  update public.roles set permissions = array(select distinct unnest(permissions || array['reports'])) where code = 'cma';
end $$;

insert into public.roles (code, name, name_hi, permissions, app_access, sort_order)
values ('cashier', 'Cashier', 'कैशियर', array['bill_new','bills_view','credit','close_day'], 'pos', 4)
on conflict (code) do nothing;

-- 2. POS machines and POS log-ins ----------------------------------------
create table public.pos_devices (
  id            bigint generated always as identity primary key,
  name          text not null,
  token_hash    text not null unique,          -- the machine keeps the secret; we keep only its fingerprint
  pair_code     text not null,                 -- 6 digits shown on the machine, typed/checked by the owner
  status        text not null default 'pending' check (status in ('pending', 'approved', 'revoked')),
  created_at    timestamptz not null default now(),
  approved_by   uuid references auth.users(id),
  approved_at   timestamptz,
  last_seen_at  timestamptz,
  last_user     text
);
create trigger pos_devices_no_delete before delete on public.pos_devices for each row execute function public.block_delete();

-- A login session that came through an approved POS (written by the 'account' server function)
create table public.pos_sessions (
  session_id  uuid primary key,
  device_id   bigint not null references public.pos_devices(id),
  user_id     uuid not null references auth.users(id),
  created_at  timestamptz not null default now()
);
alter table public.pos_devices  enable row level security;
alter table public.pos_sessions enable row level security;
revoke all on public.pos_devices, public.pos_sessions from anon, authenticated;

-- Is this login session running on an approved POS machine?
create or replace function public.on_pos()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.pos_sessions s join public.pos_devices d on d.id = s.device_id
     where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
       and s.user_id = auth.uid() and d.status = 'approved')
$$;

-- 3. Every rule now also asks "is a POS-only login really on a POS?" ------
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select pr.role from public.profiles pr join public.roles r on r.code = pr.role
   where pr.id = auth.uid() and pr.active and r.active
     and (r.app_access <> 'pos' or public.on_pos())
$$;

create or replace function public.has_perm(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles pr join public.roles r on r.code = pr.role
     where pr.id = auth.uid() and pr.active and r.active
       and (r.app_access <> 'pos' or public.on_pos())
       and (r.code = 'owner' or p_key = any (r.permissions)))
$$;

create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', pr.id, 'username', pr.username, 'full_name', pr.full_name, 'email', pr.email, 'phone', pr.phone,
    'role', pr.role, 'role_name', r.name, 'role_name_hi', r.name_hi, 'app_access', coalesce(r.app_access, 'both'),
    'on_pos', public.on_pos(),
    'wrong_app', coalesce(r.app_access = 'pos' and not public.on_pos(), false),
    'active', pr.active and coalesce(r.active, false), 'pending', pr.pending,
    'permissions', case when pr.role = 'owner' then to_jsonb(public.all_permissions())
                        when pr.active and r.active and (r.app_access <> 'pos' or public.on_pos()) then to_jsonb(r.permissions)
                        else '[]'::jsonb end)
    from public.profiles pr left join public.roles r on r.code = pr.role
   where pr.id = auth.uid()
$$;

-- 4. Roles: save with "where may it log in" ----------------------------
drop function public.save_role(text, text, text, text[], boolean);
create or replace function public.save_role(p_code text, p_name text, p_name_hi text, p_permissions text[],
                                            p_active boolean, p_app_access text default 'both')
returns public.roles language plpgsql security definer set search_path = public as $$
declare
  v_code text := lower(trim(coalesce(p_code, '')));
  v_bad  text[];
  v      public.roles;
begin
  if not public.is_owner() then raise exception 'Only the owner can change roles'; end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Role name is required'; end if;
  if coalesce(p_app_access, 'both') not in ('pos', 'admin', 'both') then raise exception 'Unknown app choice'; end if;
  if v_code = '' then
    v_code := trim(both '_' from regexp_replace(lower(p_name), '[^a-z0-9]+', '_', 'g'));
    if length(v_code) < 2 then v_code := 'role_' || substr(md5(random()::text), 1, 6); end if;
    while exists (select 1 from public.roles where code = v_code) loop
      v_code := left(v_code, 24) || '_' || substr(md5(random()::text), 1, 4);
    end loop;
  end if;
  if v_code = 'owner' then raise exception 'The Owner role cannot be changed'; end if;
  select array_agg(x) into v_bad from unnest(coalesce(p_permissions, '{}')) x where x <> all (public.all_permissions());
  if v_bad is not null then raise exception 'Unknown permission: %', array_to_string(v_bad, ', '); end if;
  if not coalesce(p_active, true)
     and exists (select 1 from public.profiles where role = v_code and (active or pending)) then
    raise exception 'Move everyone off this role before removing it';
  end if;
  insert into public.roles as r (code, name, name_hi, permissions, active, app_access)
  values (v_code, trim(p_name), trim(coalesce(p_name_hi, '')),
          (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_permissions, '{}')) x),
          coalesce(p_active, true), coalesce(p_app_access, 'both'))
  on conflict (code) do update
     set name = excluded.name, name_hi = excluded.name_hi, permissions = excluded.permissions,
         active = excluded.active, app_access = excluded.app_access, updated_at = now()
  returning * into v;
  return v;
end $$;

-- 5. POS machines: owner's buttons -------------------------------------
create or replace function public.list_devices()
returns table (id bigint, name text, pair_code text, status text, created_at timestamptz,
               approved_at timestamptz, last_seen_at timestamptz, last_user text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('devices') then perform public.deny('devices'); end if;
  return query select d.id, d.name, d.pair_code, d.status, d.created_at, d.approved_at, d.last_seen_at, d.last_user
                 from public.pos_devices d order by (d.status = 'pending') desc, d.created_at desc;
end $$;

create or replace function public.set_device(p_id bigint, p_status text, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v public.pos_devices;
begin
  if not public.has_perm('devices') then perform public.deny('devices'); end if;
  if p_status not in ('approved', 'revoked') then raise exception 'Unknown device status'; end if;
  select * into v from public.pos_devices where id = p_id;
  if not found then raise exception 'Device not found'; end if;
  update public.pos_devices
     set status = p_status, name = coalesce(nullif(trim(coalesce(p_name, '')), ''), name),
         approved_by = case when p_status = 'approved' then auth.uid() else approved_by end,
         approved_at = case when p_status = 'approved' then now() else approved_at end
   where id = p_id;
  perform public.log_account(auth.uid(), 'DEVICE_' || upper(p_status), coalesce(nullif(trim(coalesce(p_name, '')), ''), v.name));
end $$;

-- 6. Owner home dashboard ------------------------------------------------
create or replace function public.dashboard(p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  d date := coalesce(p_date, public.today_ist());
  r jsonb;
begin
  if not (public.has_perm('reports') or public.has_perm('alerts')) then perform public.deny('reports'); end if;
  select jsonb_build_object(
    'date', d,
    'sales', (select jsonb_build_object(
        'bills', count(*) filter (where status = 'ACTIVE'),
        'total', coalesce(sum(total) filter (where status = 'ACTIVE'), 0),
        'cash',  coalesce(sum(total) filter (where status = 'ACTIVE' and payment_mode = 'CASH'), 0),
        'upi',   coalesce(sum(total) filter (where status = 'ACTIVE' and payment_mode = 'UPI'), 0),
        'credit', coalesce(sum(total) filter (where status = 'ACTIVE' and payment_mode = 'UDHAAR'), 0),
        'discount', coalesce(sum(discount) filter (where status = 'ACTIVE'), 0),
        'cancelled', count(*) filter (where status = 'CANCELLED'),
        'offline', count(*) filter (where offline_at is not null))
      from public.bills where bill_date = d),
    'received', (select coalesce(sum(p.amount), 0) from public.payments p
                  where p.pay_date = d and not exists (select 1 from public.payment_cancellations c where c.payment_id = p.id)),
    'returns', (select coalesce(sum(amount), 0) from public.bill_returns where return_date = d),
    'closing', (select jsonb_build_object('expected', expected_cash, 'counted', counted_cash, 'difference', difference, 'at', closed_at)
                  from public.day_closings where close_date = d),
    'week', (select coalesce(jsonb_agg(jsonb_build_object('date', g.day::date, 'total', coalesce(s.total, 0)) order by g.day), '[]'::jsonb)
               from generate_series(d - 6, d, interval '1 day') as g(day)
               left join (select bill_date, sum(total) total from public.bills where status = 'ACTIVE' and bill_date between d - 6 and d group by bill_date) s
                 on s.bill_date = g.day::date),
    'top_products', (select coalesce(jsonb_agg(x order by (x->>'amount')::numeric desc), '[]'::jsonb) from (
                       select jsonb_build_object('name', p.name || ' ' || p.pack_size, 'qty', sum(i.qty), 'amount', sum(i.amount)) x
                         from public.bill_items i join public.bills b on b.id = i.bill_id join public.products p on p.id = i.product_id
                        where b.bill_date = d and b.status = 'ACTIVE' group by p.name, p.pack_size order by sum(i.amount) desc limit 5) t),
    'credit_due', (select jsonb_build_object('total', coalesce(sum(balance) filter (where balance > 0), 0),
                                             'over_90', coalesce(sum(due_over_90), 0),
                                             'over_limit', count(*) filter (where credit_limit is not null and balance > credit_limit))
                     from public.customer_ledger),
    'low_stock', (select count(*) from public.stock_on_hand so join public.products p on p.id = so.product_id
                   where p.active and so.qty <= coalesce((select num_value from public.settings where key = 'low_stock_level'), 10)),
    'salesmen_out', (select count(*) from public.trips t where t.trip_date = d
                      and not exists (select 1 from public.trip_settlements s where s.trip_id = t.id)),
    'pending_accounts', case when public.has_perm('users') then (select count(*) from public.profiles where pending) else null end,
    'pending_devices', case when public.has_perm('devices') then (select count(*) from public.pos_devices where status = 'pending') else null end,
    'open_problems', (select count(*) from public.problem_reports where status = 'OPEN')
  ) into r;
  return r;
end $$;

-- 7. Sales report for any dates ----------------------------------------
create or replace function public.sales_report(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.has_perm('reports') then perform public.deny('reports'); end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a correct date range'; end if;
  if p_to - p_from > 366 then raise exception 'Choose at most one year'; end if;
  with b as (select * from public.bills where bill_date between p_from and p_to and status = 'ACTIVE'),
       i as (select i.*, b.bill_date, b.customer_type from public.bill_items i join b on b.id = i.bill_id)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', (select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0), 'discount', coalesce(sum(discount), 0),
                                         'avg_bill', coalesce(round(avg(total), 2), 0)) from b),
    'cancelled', (select count(*) from public.bills where bill_date between p_from and p_to and status = 'CANCELLED'),
    'returns', (select coalesce(sum(amount), 0) from public.bill_returns where return_date between p_from and p_to),
    'received', (select coalesce(sum(p.amount), 0) from public.payments p where p.pay_date between p_from and p_to
                   and not exists (select 1 from public.payment_cancellations c where c.payment_id = p.id)),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', bill_date, 'bills', n, 'total', t) order by bill_date), '[]'::jsonb)
                 from (select bill_date, count(*) n, sum(total) t from b group by bill_date) x),
    'by_mode', (select coalesce(jsonb_agg(jsonb_build_object('mode', payment_mode, 'bills', n, 'total', t) order by t desc), '[]'::jsonb)
                  from (select payment_mode, count(*) n, sum(total) t from b group by payment_mode) x),
    'by_type', (select coalesce(jsonb_agg(jsonb_build_object('type', customer_type, 'bills', n, 'total', t) order by t desc), '[]'::jsonb)
                  from (select customer_type, count(*) n, sum(total) t from b group by customer_type) x),
    'by_staff', (select coalesce(jsonb_agg(jsonb_build_object('name', nm, 'bills', n, 'total', t) order by t desc), '[]'::jsonb)
                   from (select coalesce(billed_by_name, '—') nm, count(*) n, sum(total) t from b group by 1) x),
    'by_product', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name || ' ' || p.pack_size, 'qty', q, 'free', f, 'amount', a) order by a desc), '[]'::jsonb)
                     from (select product_id, sum(qty) filter (where not is_free) q, sum(qty) filter (where is_free) f, sum(amount) a
                             from i group by product_id) x join public.products p on p.id = x.product_id),
    'by_customer', (select coalesce(jsonb_agg(jsonb_build_object('name', nm, 'type', tp, 'bills', n, 'total', t) order by t desc), '[]'::jsonb)
                      from (select coalesce(customer_name, 'Cash customer') nm, customer_type tp, count(*) n, sum(total) t
                              from b group by 1, 2 order by sum(total) desc limit 50) x),
    'salesmen', (select coalesce(jsonb_agg(jsonb_build_object('name', sm.name, 'trips', n, 'sold', ev, 'cash', c, 'upi', u, 'credit', cr, 'difference', df) order by sm.name), '[]'::jsonb)
                   from (select t.salesman_id, count(*) n, sum(s.expected_value) ev, sum(s.cash) c, sum(s.upi) u, sum(s.credit_amount) cr, sum(s.difference) df
                           from public.trips t join public.trip_settlements s on s.trip_id = t.id
                          where t.trip_date between p_from and p_to group by t.salesman_id) x
                   join public.salesmen sm on sm.id = x.salesman_id)
  ) into r;
  return r;
end $$;

-- 8. Who may call what --------------------------------------------------
revoke execute on function public.on_pos() from public, anon;
revoke execute on function public.list_devices() from public, anon;
revoke execute on function public.set_device(bigint, text, text) from public, anon;
revoke execute on function public.dashboard(date) from public, anon;
revoke execute on function public.sales_report(date, date) from public, anon;
revoke execute on function public.save_role(text, text, text, text[], boolean, text) from public, anon;
revoke execute on function public.my_role() from public, anon;
revoke execute on function public.has_perm(text) from public, anon;
revoke execute on function public.my_access() from public, anon;
revoke execute on function public.all_permissions() from public, anon;
grant execute on function public.on_pos() to authenticated;
grant execute on function public.list_devices() to authenticated;
grant execute on function public.set_device(bigint, text, text) to authenticated;
grant execute on function public.dashboard(date) to authenticated;
grant execute on function public.sales_report(date, date) to authenticated;
grant execute on function public.save_role(text, text, text, text[], boolean, text) to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.has_perm(text) to authenticated;
grant execute on function public.my_access() to authenticated;
grant execute on function public.all_permissions() to authenticated;
