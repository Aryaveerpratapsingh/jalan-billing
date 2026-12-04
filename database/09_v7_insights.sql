-- =====================================================================
-- v7: Jalan App insights
--   * comparisons (vs yesterday / last week / last month), 30-day trend, product mix
--   * monthly sales target (setting) and month-to-date
--   * activity feed, customer page, one search bar
--   * per-person saved choices (Home card order, alerts) and a profile photo link
-- =====================================================================

alter table public.profiles
  add column prefs jsonb not null default '{}'::jsonb,
  add column avatar_url text;

insert into public.settings (key, num_value) values ('monthly_target', 0) on conflict (key) do nothing;

-- What the app needs to know about the logged-in person (now with saved choices + photo)
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', pr.id, 'username', pr.username, 'full_name', pr.full_name, 'email', pr.email, 'phone', pr.phone,
    'avatar_url', pr.avatar_url, 'prefs', pr.prefs,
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

-- Save my own choices (merged into what is already saved)
create or replace function public.update_my_prefs(p_prefs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'Not allowed: please log in'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'Bad preferences'; end if;
  if length(p_prefs::text) > 8000 then raise exception 'Preferences too large'; end if;
  update public.profiles set prefs = prefs || p_prefs, updated_at = now() where id = auth.uid() returning prefs into v;
  return v;
end $$;

-- Comparisons, target, 30-day trend and product mix for the owner Home
create or replace function public.insights(p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  d date := coalesce(p_date, public.today_ist());
  m0 date := date_trunc('month', coalesce(p_date, public.today_ist()))::date;
  pm0 date := (date_trunc('month', coalesce(p_date, public.today_ist())) - interval '1 month')::date;
  pm_end date;
  r jsonb;
begin
  if not (public.has_perm('reports') or public.has_perm('alerts')) then perform public.deny('reports'); end if;
  pm_end := least(pm0 + (d - m0), m0 - 1);
  with s as (select bill_date, sum(total) t, count(*) n from public.bills
              where status = 'ACTIVE' and bill_date between least(pm0, d - 29) and d group by bill_date)
  select jsonb_build_object(
    'date', d,
    'today', coalesce((select t from s where bill_date = d), 0),
    'yesterday', coalesce((select t from s where bill_date = d - 1), 0),
    'last_week_day', coalesce((select t from s where bill_date = d - 7), 0),
    'mtd', coalesce((select sum(t) from s where bill_date between m0 and d), 0),
    'mtd_bills', coalesce((select sum(n) from s where bill_date between m0 and d), 0),
    'last_mtd', coalesce((select sum(t) from s where bill_date between pm0 and pm_end), 0),
    'target', coalesce((select num_value from public.settings where key = 'monthly_target'), 0),
    'day_of_month', extract(day from d)::int,
    'days_in_month', extract(day from (m0 + interval '1 month' - interval '1 day'))::int,
    'trend30', (select coalesce(jsonb_agg(jsonb_build_object('date', g.day::date, 'total', coalesce(s.t, 0)) order by g.day), '[]'::jsonb)
                  from generate_series(d - 29, d, interval '1 day') g(day) left join s on s.bill_date = g.day::date),
    'mix30', (with p as (
                select coalesce(pr.category, pr.name) k, sum(i.amount) a
                  from public.bill_items i join public.bills b on b.id = i.bill_id join public.products pr on pr.id = i.product_id
                 where b.status = 'ACTIVE' and b.bill_date between d - 29 and d group by 1),
              ranked as (select k, a, row_number() over (order by a desc) rn from p)
              select coalesce(jsonb_agg(jsonb_build_object('name', k, 'amount', a) order by a desc), '[]'::jsonb)
                from (select case when rn <= 5 then k else 'Others' end k, sum(a) a from ranked group by 1) z)
  ) into r;
  return r;
end $$;

-- Everything that happened, newest first
create or replace function public.activity_feed(p_limit int default 40, p_before timestamptz default null)
returns table (at timestamptz, kind text, title text, detail text, amount numeric, actor text)
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(p_limit, 40), 1), 200);
        bef timestamptz := coalesce(p_before, now() + interval '1 minute');
begin
  if not (public.has_perm('reports') or public.has_perm('alerts')) then perform public.deny('reports'); end if;
  return query
  select * from (
    select b.bill_time, 'BILL'::text, b.bill_no, coalesce(b.customer_name, 'Cash customer') || ' · ' || b.payment_mode, b.total, b.billed_by_name
      from public.bills b where b.bill_time < bef
    union all
    select b.cancelled_at, 'CANCEL', b.bill_no, coalesce(b.cancel_reason, ''), b.total, (select full_name from public.profiles where id = b.cancelled_by)
      from public.bills b where b.cancelled_at is not null and b.cancelled_at < bef
    union all
    select p.created_at, 'PAYMENT', coalesce(c.name, 'Customer'), p.mode || coalesce(' · ' || nullif(p.note, ''), ''), p.amount, (select full_name from public.profiles where id = p.created_by)
      from public.payments p left join public.customers c on c.id = p.customer_id where p.created_at < bef
    union all
    select r.created_at, 'RETURN', pr.name || ' ' || pr.pack_size, coalesce(r.reason, ''), r.amount, (select full_name from public.profiles where id = r.created_by)
      from public.bill_returns r join public.products pr on pr.id = r.product_id where r.created_at < bef
    union all
    select m.created_at, case m.reason when 'DAMAGE' then 'DAMAGE' else 'STOCK_IN' end, pr.name || ' ' || pr.pack_size, coalesce(m.note, ''), abs(m.qty), (select full_name from public.profiles where id = m.created_by)
      from public.stock_moves m join public.products pr on pr.id = m.product_id where m.reason in ('DAMAGE', 'STOCK_IN') and m.created_at < bef
    union all
    select s.settled_at, 'HISAB', sm.name, 'sold ' || s.expected_value || ' · difference ' || s.difference, s.difference, (select full_name from public.profiles where id = s.settled_by)
      from public.trip_settlements s join public.trips t on t.id = s.trip_id join public.salesmen sm on sm.id = t.salesman_id where s.settled_at < bef
    union all
    select dc.closed_at, 'DAY_CLOSE', to_char(dc.close_date, 'DD Mon YYYY'), 'expected ' || dc.expected_cash || ' · counted ' || dc.counted_cash, dc.difference, (select full_name from public.profiles where id = dc.closed_by)
      from public.day_closings dc where dc.closed_at < bef
    union all
    select a.at, 'ACCOUNT', coalesce((select full_name from public.profiles where id = a.target), ''), a.action || coalesce(': ' || a.detail, ''), null::numeric, a.by_name
      from public.account_changes a where a.at < bef
    union all
    select pr2.created_at, 'PROBLEM', left(pr2.message, 80), coalesce(pr2.screen, ''), null::numeric, pr2.reporter_name
      from public.problem_reports pr2 where pr2.created_at < bef
  ) x(at, kind, title, detail, amount, actor)
  order by x.at desc
  limit lim;
end $$;

-- One customer's page
create or replace function public.customer_profile(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.has_perm('reports') or public.has_perm('customers') or public.has_perm('credit')) then perform public.deny('reports'); end if;
  if not exists (select 1 from public.customers where id = p_id) then raise exception 'Customer not found'; end if;
  with b as (select * from public.bills where customer_id = p_id and status = 'ACTIVE')
  select jsonb_build_object(
    'customer', (select to_jsonb(c) - 'created_by' from public.customers c where c.id = p_id),
    'stats', (select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0), 'avg', coalesce(round(avg(total), 2), 0),
                                        'first', min(bill_date), 'last', max(bill_date)) from b),
    'ledger', (select to_jsonb(l) from public.customer_ledger l where l.customer_id = p_id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('bill_no', bill_no, 'date', bill_date, 'total', total, 'mode', payment_mode) order by bill_time desc), '[]'::jsonb)
                 from (select * from b order by bill_time desc limit 10) z),
    'top_products', (select coalesce(jsonb_agg(jsonb_build_object('name', nm, 'qty', q, 'amount', a) order by a desc), '[]'::jsonb)
                       from (select pr.name || ' ' || pr.pack_size nm, sum(i.qty) q, sum(i.amount) a
                               from public.bill_items i join b on b.id = i.bill_id join public.products pr on pr.id = i.product_id
                              group by 1 order by 3 desc limit 8) z),
    'monthly', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m, 'Mon'), 'total', coalesce(t, 0)) order by m), '[]'::jsonb)
                  from generate_series(date_trunc('month', public.today_ist()) - interval '5 months', date_trunc('month', public.today_ist()), interval '1 month') m
                  left join (select date_trunc('month', bill_date) mm, sum(total) t from b group by 1) x on x.mm = m)
  ) into r;
  return r;
end $$;

-- One search bar: bills, customers, products
create or replace function public.search_all(p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, ''));
        pat text;
begin
  if public.my_role() is null then perform public.deny('search'); end if;
  if length(q) < 2 then return jsonb_build_object('bills', '[]'::jsonb, 'customers', '[]'::jsonb, 'products', '[]'::jsonb); end if;
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return jsonb_build_object(
    'bills', (select coalesce(jsonb_agg(to_jsonb(z)), '[]'::jsonb) from (
                select id, bill_no, bill_date, coalesce(customer_name, 'Cash customer') customer_name, total, status, payment_mode
                  from public.bills where bill_no ilike pat or customer_name ilike pat order by bill_time desc limit 8) z),
    'customers', (select coalesce(jsonb_agg(to_jsonb(z)), '[]'::jsonb) from (
                select id, name, customer_type, phone from public.customers
                 where name ilike pat or phone ilike pat order by name limit 8) z),
    'products', (select coalesce(jsonb_agg(to_jsonb(z)), '[]'::jsonb) from (
                select id, name, pack_size, barcode, active from public.products
                 where name ilike pat or barcode = q or coalesce(category, '') ilike pat order by name limit 8) z));
end $$;

-- Sales report now also gives each customer's id (to open their page)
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
    'by_customer', (select coalesce(jsonb_agg(jsonb_build_object('id', cid, 'name', nm, 'type', tp, 'bills', n, 'total', t) order by t desc), '[]'::jsonb)
                      from (select customer_id cid, coalesce(customer_name, 'Cash customer') nm, customer_type tp, count(*) n, sum(total) t
                              from b group by 1, 2, 3 order by sum(total) desc limit 50) x),
    'salesmen', (select coalesce(jsonb_agg(jsonb_build_object('name', sm.name, 'trips', n, 'sold', ev, 'cash', c, 'upi', u, 'credit', cr, 'difference', df) order by sm.name), '[]'::jsonb)
                   from (select t.salesman_id, count(*) n, sum(s.expected_value) ev, sum(s.cash) c, sum(s.upi) u, sum(s.credit_amount) cr, sum(s.difference) df
                           from public.trips t join public.trip_settlements s on s.trip_id = t.id
                          where t.trip_date between p_from and p_to group by t.salesman_id) x
                   join public.salesmen sm on sm.id = x.salesman_id)
  ) into r;
  return r;
end $$;

revoke execute on function public.update_my_prefs(jsonb) from public, anon;
revoke execute on function public.insights(date) from public, anon;
revoke execute on function public.activity_feed(int, timestamptz) from public, anon;
revoke execute on function public.customer_profile(bigint) from public, anon;
revoke execute on function public.search_all(text) from public, anon;
revoke execute on function public.my_access() from public, anon;
grant execute on function public.update_my_prefs(jsonb) to authenticated;
grant execute on function public.insights(date) to authenticated;
grant execute on function public.activity_feed(int, timestamptz) to authenticated;
grant execute on function public.customer_profile(bigint) to authenticated;
grant execute on function public.search_all(text) to authenticated;
grant execute on function public.my_access() to authenticated;
