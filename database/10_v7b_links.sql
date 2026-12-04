-- v7b: activity rows carry a link (bill id or customer id); customer page bills carry their id
drop function if exists public.activity_feed(int, timestamptz);
create or replace function public.activity_feed(p_limit int default 40, p_before timestamptz default null)
returns table (at timestamptz, kind text, title text, detail text, amount numeric, actor text, ref bigint)
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(p_limit, 40), 1), 200);
        bef timestamptz := coalesce(p_before, now() + interval '1 minute');
begin
  if not (public.has_perm('reports') or public.has_perm('alerts')) then perform public.deny('reports'); end if;
  return query
  select * from (
    select b.bill_time, 'BILL'::text, b.bill_no, coalesce(b.customer_name, 'Cash customer') || ' · ' || b.payment_mode, b.total, b.billed_by_name, b.id
      from public.bills b where b.bill_time < bef
    union all
    select b.cancelled_at, 'CANCEL', b.bill_no, coalesce(b.cancel_reason, ''), b.total, (select full_name from public.profiles where id = b.cancelled_by), b.id
      from public.bills b where b.cancelled_at is not null and b.cancelled_at < bef
    union all
    select p.created_at, 'PAYMENT', coalesce(c.name, 'Customer'), p.mode || coalesce(' · ' || nullif(p.note, ''), ''), p.amount, (select full_name from public.profiles where id = p.created_by), p.customer_id
      from public.payments p left join public.customers c on c.id = p.customer_id where p.created_at < bef
    union all
    select r.created_at, 'RETURN', pr.name || ' ' || pr.pack_size, coalesce(r.reason, ''), r.amount, (select full_name from public.profiles where id = r.created_by), r.bill_id
      from public.bill_returns r join public.products pr on pr.id = r.product_id where r.created_at < bef
    union all
    select m.created_at, case m.reason when 'DAMAGE' then 'DAMAGE' else 'STOCK_IN' end, pr.name || ' ' || pr.pack_size, coalesce(m.note, ''), abs(m.qty), (select full_name from public.profiles where id = m.created_by), null::bigint
      from public.stock_moves m join public.products pr on pr.id = m.product_id where m.reason in ('DAMAGE', 'STOCK_IN') and m.created_at < bef
    union all
    select s.settled_at, 'HISAB', sm.name, 'sold ' || s.expected_value || ' · difference ' || s.difference, s.difference, (select full_name from public.profiles where id = s.settled_by), null::bigint
      from public.trip_settlements s join public.trips t on t.id = s.trip_id join public.salesmen sm on sm.id = t.salesman_id where s.settled_at < bef
    union all
    select dc.closed_at, 'DAY_CLOSE', to_char(dc.close_date, 'DD Mon YYYY'), 'expected ' || dc.expected_cash || ' · counted ' || dc.counted_cash, dc.difference, (select full_name from public.profiles where id = dc.closed_by), null::bigint
      from public.day_closings dc where dc.closed_at < bef
    union all
    select a.at, 'ACCOUNT', coalesce((select full_name from public.profiles where id = a.target), ''), a.action || coalesce(': ' || a.detail, ''), null::numeric, a.by_name, null::bigint
      from public.account_changes a where a.at < bef
    union all
    select pr2.created_at, 'PROBLEM', left(pr2.message, 80), coalesce(pr2.screen, ''), null::numeric, pr2.reporter_name, null::bigint
      from public.problem_reports pr2 where pr2.created_at < bef
  ) x(at, kind, title, detail, amount, actor, ref)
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
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bill_no', bill_no, 'date', bill_date, 'total', total, 'mode', payment_mode) order by bill_time desc), '[]'::jsonb)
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

revoke execute on function public.activity_feed(int, timestamptz) from public, anon;
grant execute on function public.activity_feed(int, timestamptz) to authenticated;
revoke execute on function public.customer_profile(bigint) from public, anon;
grant execute on function public.customer_profile(bigint) to authenticated;
