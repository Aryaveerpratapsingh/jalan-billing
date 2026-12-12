-- v15: Stock correction (owner / CMA) + a full Activity log of everything every login did.
-- Plain English:
--  * correct_stock(): the owner or CMA types the REAL stock of a product (e.g. 1000 kg instead of 1300).
--    The database works out the difference (-300) and writes it as a correction line in the stock register.
--    A reason must be picked (wrong entry earlier, weight error, shelf count different, spilled / lost, other);
--    "other" also needs a note. Nothing is deleted: the old entry and the correction both stay on record.
--    Every correction sends a "Stock corrected" phone alert (kind 'correction').
--  * activity_log(): one list of everything done in the system - bills, cancels, payments, returns, stock in,
--    damage, corrections, salesman hisab, day close, cash expenses, rate and product changes, account changes,
--    problem reports and "opened the billing app" - with who did it. Filter by person and by type.
--  * activity_people(): the people who appear in the log, for the person filter.

create or replace function public.correct_stock(p_product_id bigint, p_new_qty numeric, p_reason text, p_note text default null)
returns public.stock_moves language plpgsql security definer set search_path = public as $$
declare
  v_prod  public.products;
  v_now   numeric;
  v_diff  numeric;
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
  v_lbl   text;
  v_unit  text;
  v_move  public.stock_moves;
  v_name  text;
begin
  if not public.has_perm('stock_adjust') then perform public.deny('stock_adjust'); end if;
  select * into v_prod from products where id = p_product_id;
  if not found then raise exception 'Product not found'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'Enter the correct stock (0 or more)'; end if;
  v_lbl := case p_reason when 'WRONG_ENTRY' then 'Wrong entry earlier' when 'WEIGHT_ERROR' then 'Weight error'
             when 'SHELF_COUNT' then 'Shelf count different' when 'LOST' then 'Spilled / lost' when 'OTHER' then 'Other' end;
  if v_lbl is null then raise exception 'Pick why the stock is being corrected'; end if;
  if p_reason = 'OTHER' and v_note is null then raise exception 'Write why the stock is being corrected'; end if;

  select coalesce(sum(qty), 0) into v_now from stock_moves where product_id = p_product_id;
  v_diff := round(p_new_qty - v_now, 3);
  if v_diff = 0 then raise exception 'Stock is already %', trim(to_char(v_now, 'FM999999990.###')); end if;
  v_unit := case when v_prod.unit = 'kg' then ' kg' else ' ' || coalesce(v_prod.unit, '') end;

  insert into stock_moves (product_id, qty, reason, note, created_by)
  values (p_product_id, v_diff, 'ADJUSTMENT',
          v_lbl || coalesce(' · ' || v_note, '') || ' (was ' || trim(to_char(v_now, 'FM999999990.###')) || ', now ' || trim(to_char(p_new_qty, 'FM999999990.###')) || ')',
          auth.uid())
  returning * into v_move;

  select coalesce(nullif(trim(full_name), ''), username) into v_name from profiles where id = auth.uid();
  perform public.notify('correction', 'Stock corrected · ' || v_prod.name || ' ' || v_prod.pack_size,
    trim(to_char(v_now, 'FM999999990.###')) || ' → ' || trim(to_char(p_new_qty, 'FM999999990.###')) || v_unit ||
    ' (' || case when v_diff > 0 then '+' else '' end || trim(to_char(v_diff, 'FM999999990.###')) || ') · ' || v_lbl ||
    coalesce(' · ' || v_note, '') || ' · by ' || coalesce(v_name, '?'), '/');
  return v_move;
end $$;
revoke execute on function public.correct_stock(bigint, numeric, text, text) from public, anon;
grant  execute on function public.correct_stock(bigint, numeric, text, text) to authenticated;

-- Everything, newest first. p_actor = one person only; p_kinds = only these kinds.
create or replace function public.activity_log(p_limit int default 50, p_before timestamptz default null,
                                               p_actor uuid default null, p_kinds text[] default null)
returns table (at timestamptz, kind text, title text, detail text, amount numeric, unit text, actor text, actor_id uuid, ref bigint)
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(p_limit, 50), 1), 200);
        bef timestamptz := coalesce(p_before, now() + interval '1 minute');
begin
  if not (public.has_perm('reports') or public.has_perm('alerts')) then perform public.deny('reports'); end if;
  return query
  select * from (
    select b.bill_time, 'BILL'::text, b.bill_no, coalesce(b.customer_name, 'Cash customer') || ' · ' || b.payment_mode, b.total, null::text, b.billed_by_name, b.created_by, b.id
      from bills b where b.bill_time < bef
    union all
    select b.cancelled_at, 'CANCEL', b.bill_no, coalesce(b.cancel_reason, ''), b.total, null, (select full_name from profiles where id = b.cancelled_by), b.cancelled_by, b.id
      from bills b where b.cancelled_at is not null and b.cancelled_at < bef
    union all
    select p.created_at, 'PAYMENT', coalesce(c.name, 'Customer'), p.mode || coalesce(' · ' || nullif(p.note, ''), ''), p.amount, null, (select full_name from profiles where id = p.created_by), p.created_by, p.customer_id
      from payments p left join customers c on c.id = p.customer_id where p.created_at < bef
    union all
    select r.created_at, 'RETURN', pr.name || ' ' || pr.pack_size, coalesce(r.reason, ''), r.amount, null, (select full_name from profiles where id = r.created_by), r.created_by, r.bill_id
      from bill_returns r join products pr on pr.id = r.product_id where r.created_at < bef
    union all
    select m.created_at, case m.reason when 'DAMAGE' then 'DAMAGE' when 'STOCK_IN' then 'STOCK_IN' else 'CORRECTION' end,
           pr.name || ' ' || pr.pack_size, coalesce(m.note, ''), m.qty, pr.unit, (select full_name from profiles where id = m.created_by), m.created_by, null::bigint
      from stock_moves m join products pr on pr.id = m.product_id
     where m.reason in ('DAMAGE', 'STOCK_IN', 'ADJUSTMENT', 'OPENING') and m.created_at < bef
    union all
    select s.settled_at, 'HISAB', sm.name, 'sold ' || s.expected_value || ' · difference ' || s.difference, s.difference, null, (select full_name from profiles where id = s.settled_by), s.settled_by, null::bigint
      from trip_settlements s join trips t on t.id = s.trip_id join salesmen sm on sm.id = t.salesman_id where s.settled_at < bef
    union all
    select dc.closed_at, 'DAY_CLOSE', to_char(dc.close_date, 'DD Mon YYYY'),
           'expected ' || dc.expected_cash || ' · counted ' || dc.counted_cash || case when dc.cash_expenses > 0 then ' · expenses ' || dc.cash_expenses else '' end,
           dc.difference, null, (select full_name from profiles where id = dc.closed_by), dc.closed_by, null::bigint
      from day_closings dc where dc.closed_at < bef
    union all
    select e.created_at, 'EXPENSE', case e.category when 'SALARY' then 'Salary / advance' when 'TEA' then 'Tea, coffee & snacks' when 'SUPPLIES' then 'Shop supplies'
             when 'TRANSPORT' then 'Transport' when 'REPAIR' then 'Repairs' else 'Other' end,
           concat_ws(' · ', e.paid_to, e.note), e.amount, null, e.created_by_name, e.created_by, null::bigint
      from cash_expenses e where e.created_at < bef
    union all
    select e.cancelled_at, 'EXPENSE_CANCEL', 'Expense ₹' || e.amount || ' cancelled', coalesce(e.cancel_reason, ''), e.amount, null, (select full_name from profiles where id = e.cancelled_by), e.cancelled_by, null::bigint
      from cash_expenses e where e.cancelled_at is not null and e.cancelled_at < bef
    union all
    select pz.created_at, 'RATE', pr.name || ' ' || pr.pack_size, coalesce((select name from customer_types where code = pz.customer_type), pz.customer_type) || ' rate', pz.rate, null,
           (select full_name from profiles where id = pz.set_by), pz.set_by, null::bigint
      from prices pz join products pr on pr.id = pz.product_id where pz.created_at < bef
    union all
    select pc.at, 'PRODUCT', coalesce(pr.name || ' ' || pr.pack_size, 'Product #' || pc.product_id), pc.field || ': ' || coalesce(pc.old_value, '—') || ' → ' || coalesce(pc.new_value, '—'), null::numeric, null,
           pc.by_name, pc.changed_by, null::bigint
      from product_changes pc left join products pr on pr.id = pc.product_id where pc.at < bef
    union all
    select a.at, 'ACCOUNT', coalesce((select full_name from profiles where id = a.target), ''), a.action || coalesce(': ' || a.detail, ''), null::numeric, null, a.by_name, a.by_user, null::bigint
      from account_changes a where a.at < bef
    union all
    select pr2.created_at, 'PROBLEM', left(pr2.message, 80), coalesce(pr2.screen, ''), null::numeric, null, pr2.reporter_name, pr2.created_by, null::bigint
      from problem_reports pr2 where pr2.created_at < bef
    union all
    select ck.at, 'CHECKIN', 'Opened the billing app', 'first time today', null::numeric, null,
           (select coalesce(nullif(trim(full_name), ''), username) from profiles where id = ck.user_id), ck.user_id, null::bigint
      from staff_checkins ck where ck.at < bef
  ) x(at, kind, title, detail, amount, unit, actor, actor_id, ref)
  where (p_actor is null or x.actor_id = p_actor)
    and (p_kinds is null or x.kind = any (p_kinds))
  order by x.at desc
  limit lim;
end $$;
revoke execute on function public.activity_log(int, timestamptz, uuid, text[]) from public, anon;
grant  execute on function public.activity_log(int, timestamptz, uuid, text[]) to authenticated;

create or replace function public.activity_people()
returns table (id uuid, name text, username text, role_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm('reports') or public.has_perm('alerts')) then perform public.deny('reports'); end if;
  return query
  select pr.id, coalesce(nullif(trim(pr.full_name), ''), pr.username), pr.username, r.name
    from profiles pr left join roles r on r.code = pr.role
   where not coalesce(pr.pending, false)
   order by 2;
end $$;
revoke execute on function public.activity_people() from public, anon;
grant  execute on function public.activity_people() to authenticated;
