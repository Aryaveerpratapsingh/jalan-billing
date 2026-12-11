-- v14: Cash expenses - money taken out of the galla (salary, coffee packs, hi-tea, auto fare...)
-- Plain English:
--  * Whenever cash is taken from the counter for a shop expense, the cashier records it in the
--    billing app (Expenses tab): what for, how much, paid to whom.
--  * Close day now works out the cash that SHOULD be in the galla as
--      cash bills + udhaar paid in cash + salesman cash - cash refunds - cash expenses
--    so a ₹300 tea bill no longer shows up as "cash short ₹300".
--  * An expense can't be edited or deleted. A wrong one is CANCELLED with a reason (kept on record),
--    and only on the same day, before the day is closed. Staff can cancel only their own;
--    anyone with the "cancel bill" power (owner / CMA) can cancel any.
--  * Expenses of ₹ big_expense_alert (Settings, default 500) or more send a phone alert to the owners.
--  * Owners see each day's and month's expenses on the Jalan App Home screen.

-- 1. New permission "expenses", given to every role that can close the day
create or replace function public.all_permissions()
returns text[] language sql immutable set search_path = public as $$
  select array['bill_new','bills_view','stock_in','damage','credit','salesman','close_day',
               'discount_over','credit_over','cancel_bill','returns','cancel_payment','reopen_day',
               'stock_adjust','rates','customers','schemes','salesmen_manage','settings','alerts',
               'backup','users','reports','devices','expenses']
$$;
update public.roles set permissions = array_append(permissions, 'expenses'), updated_at = now()
 where ('close_day' = any (permissions) or code = 'owner') and not ('expenses' = any (permissions));

-- 2. The expenses register
create table if not exists public.cash_expenses (
  id              bigint generated always as identity primary key,
  exp_date        date not null default public.today_ist(),
  category        text not null check (category in ('SALARY', 'TEA', 'SUPPLIES', 'TRANSPORT', 'REPAIR', 'OTHER')),
  amount          numeric(12,2) not null check (amount > 0 and amount <= 1000000),
  paid_to         text,
  note            text,
  created_by      uuid not null references auth.users(id),
  created_by_name text,
  created_at      timestamptz not null default now(),
  cancelled_at    timestamptz,
  cancelled_by    uuid references auth.users(id),
  cancel_reason   text
);
create index if not exists cash_expenses_date_idx on public.cash_expenses (exp_date);
alter table public.cash_expenses enable row level security;
drop policy if exists "expenses readers" on public.cash_expenses;
create policy "expenses readers" on public.cash_expenses for select to authenticated
  using (public.has_perm('expenses') or public.has_perm('reports'));
-- no insert / update / delete rules: only the two functions below write here
revoke all on public.cash_expenses from anon;
revoke insert, update, delete, truncate on public.cash_expenses from authenticated;
grant select on public.cash_expenses to authenticated;
drop trigger if exists cash_expenses_no_delete on public.cash_expenses;
create trigger cash_expenses_no_delete before delete on public.cash_expenses for each row execute function public.block_delete();

insert into public.settings (key, num_value) values ('big_expense_alert', 500) on conflict (key) do nothing;

-- 3. Record an expense
create or replace function public.add_expense(p_category text, p_amount numeric, p_paid_to text default null, p_note text default null)
returns public.cash_expenses language plpgsql security definer set search_path = public as $$
declare
  v_row   public.cash_expenses;
  v_to    text := nullif(trim(coalesce(p_paid_to, '')), '');
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
  v_name  text;
  v_alert numeric;
  v_lbl   text;
begin
  if not public.has_perm('expenses') then perform public.deny('expenses'); end if;
  if p_category is null or p_category not in ('SALARY', 'TEA', 'SUPPLIES', 'TRANSPORT', 'REPAIR', 'OTHER') then
    raise exception 'Choose what the money was for';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be more than 0'; end if;
  if p_amount > 1000000 then raise exception 'Amount is too big'; end if;
  if p_category = 'SALARY' and v_to is null then raise exception 'Write whose salary or advance this is'; end if;
  if p_category = 'OTHER' and v_note is null then raise exception 'Write what the money was for'; end if;
  if exists (select 1 from day_closings where close_date = public.today_ist()) then
    raise exception 'Today is already closed. Ask an admin to reopen the day first';
  end if;
  select coalesce(nullif(trim(full_name), ''), username) into v_name from profiles where id = auth.uid();

  insert into cash_expenses (category, amount, paid_to, note, created_by, created_by_name)
  values (p_category, round(p_amount, 2), v_to, v_note, auth.uid(), v_name)
  returning * into v_row;

  select num_value into v_alert from settings where key = 'big_expense_alert';
  if v_row.amount >= coalesce(v_alert, 500) then
    v_lbl := case p_category when 'SALARY' then 'Salary / advance' when 'TEA' then 'Tea, coffee & snacks'
               when 'SUPPLIES' then 'Shop supplies' when 'TRANSPORT' then 'Transport' when 'REPAIR' then 'Repairs' else 'Other' end;
    perform public.notify('expense', 'Cash expense ₹' || v_row.amount || ' · ' || v_lbl,
      concat_ws(' · ', v_to, v_note, 'by ' || coalesce(v_name, '?')), '/');
  end if;
  return v_row;
end $$;

-- 4. Cancel a wrong expense (same day, before close; kept on record)
create or replace function public.cancel_expense(p_id bigint, p_reason text)
returns public.cash_expenses language plpgsql security definer set search_path = public as $$
declare v_row public.cash_expenses;
begin
  if not public.has_perm('expenses') then perform public.deny('expenses'); end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'A reason is required'; end if;
  select * into v_row from cash_expenses where id = p_id for update;
  if not found then raise exception 'Expense not found'; end if;
  if v_row.cancelled_at is not null then raise exception 'This expense is already cancelled'; end if;
  if v_row.exp_date <> public.today_ist() then raise exception 'Only today''s expenses can be cancelled'; end if;
  if exists (select 1 from day_closings where close_date = v_row.exp_date) then
    raise exception 'Today is already closed. Ask an admin to reopen the day first';
  end if;
  if v_row.created_by <> auth.uid() and not public.has_perm('cancel_bill') then
    raise exception 'Not allowed: you can cancel only your own expenses';
  end if;
  update cash_expenses set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = trim(p_reason)
   where id = p_id returning * into v_row;
  return v_row;
end $$;

-- 5. Close day: expenses come out of the expected cash
alter table public.day_closings add column if not exists cash_expenses numeric(14,2) not null default 0;

create or replace function public.close_day(p_counted_cash numeric, p_note text default null)
returns public.day_closings
language plpgsql security definer
set search_path = public
as $$
declare
  v_day      date := public.today_ist();
  v_bills    numeric;
  v_count    int;
  v_upi      numeric;
  v_udhaar   numeric;
  v_payments numeric;
  v_refunds  numeric;
  v_salesman numeric;
  v_expenses numeric;
  v_closing  public.day_closings;
begin
  if not public.has_perm('close_day') then
    perform public.deny('close_day');
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'Enter the cash counted in the galla';
  end if;
  if exists (select 1 from day_closings where close_date = v_day) then
    raise exception 'Today is already closed';
  end if;

  select count(*),
         coalesce(sum(total) filter (where payment_mode = 'CASH'), 0),
         coalesce(sum(total) filter (where payment_mode = 'UPI'), 0),
         coalesce(sum(total) filter (where payment_mode = 'UDHAAR'), 0)
    into v_count, v_bills, v_upi, v_udhaar
    from bills where bill_date = v_day and status = 'ACTIVE';
  select coalesce(sum(amount), 0) into v_payments from payments p
   where pay_date = v_day and mode = 'CASH'
     and not exists (select 1 from payment_cancellations x where x.payment_id = p.id);
  select coalesce(sum(amount), 0) into v_refunds from bill_returns where return_date = v_day and refund_mode = 'CASH';
  select coalesce(sum(s.cash), 0) into v_salesman from trip_settlements s
   where (s.settled_at at time zone 'Asia/Kolkata')::date = v_day;
  select coalesce(sum(amount), 0) into v_expenses from cash_expenses where exp_date = v_day and cancelled_at is null;

  insert into day_closings (close_date, bills_count, expected_cash, counted_cash, upi_total, udhaar_total,
                            note, closed_by, cash_bills, cash_payments, cash_refunds, salesman_cash, cash_expenses)
  values (v_day, v_count, v_bills + v_payments + v_salesman - v_refunds - v_expenses, p_counted_cash, v_upi, v_udhaar,
          p_note, auth.uid(), v_bills, v_payments, v_refunds, v_salesman, v_expenses)
  returning * into v_closing;
  return v_closing;
end $$;

-- 6. Day-close phone summary mentions expenses
create or replace function public.alert_day_close() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  select count(*) n, coalesce(sum(total), 0) t,
         coalesce(sum(total) filter (where payment_mode = 'CASH'), 0) cash,
         coalesce(sum(total) filter (where payment_mode = 'UPI'), 0) upi,
         coalesce(sum(total) filter (where payment_mode = 'UDHAAR'), 0) credit
    into s from bills where bill_date = new.close_date and status = 'ACTIVE';
  perform public.notify('summary', 'Day closed · ₹' || s.t || ' sales',
    s.n || ' bills · Cash ₹' || s.cash || ' · UPI ₹' || s.upi || ' · Credit ₹' || s.credit ||
    case when coalesce(new.cash_expenses, 0) > 0 then ' · Expenses ₹' || new.cash_expenses else '' end ||
    ' · Cash ' || case when new.difference = 0 then 'matched ✓' when new.difference > 0 then 'over ₹' || new.difference else 'short ₹' || abs(new.difference) end,
    '/');
  if new.difference < 0 then
    perform public.notify('cash', 'Cash short ₹' || abs(new.difference) || ' at day close',
      'Expected ₹' || new.expected_cash || ', counted ₹' || new.counted_cash || ' · by ' ||
      coalesce((select full_name from profiles where id = new.closed_by), '?'), '/');
  end if;
  return null;
end $$;

revoke execute on function public.add_expense(text, numeric, text, text) from public, anon;
grant  execute on function public.add_expense(text, numeric, text, text) to authenticated;
revoke execute on function public.cancel_expense(bigint, text) from public, anon;
grant  execute on function public.cancel_expense(bigint, text) to authenticated;
