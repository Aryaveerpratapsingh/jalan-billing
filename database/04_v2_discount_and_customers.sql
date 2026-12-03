-- =====================================================================
--  JFM BILLING - DATABASE v2
--  Adds: whole-bill discount (staff limit), customer name + type on
--  every bill, new customers typed at the counter (flagged for owner
--  approval when not Retail), frequent-buyer ranking, settings.
--  Run AFTER 01_schema.sql. Safe on a database that has no bills yet.
-- =====================================================================

-- 1. SETTINGS (owner can change; everyone logged in can read)
create table public.settings (
  key         text primary key,
  num_value   numeric,
  text_value  text,
  updated_at  timestamptz not null default now()
);
insert into public.settings (key, num_value) values ('max_staff_discount_pct', 5);

alter table public.settings enable row level security;
create policy "staff can read settings" on public.settings for select to authenticated
  using (public.my_role() is not null);
create policy "owner can change settings" on public.settings for update to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

-- 2. CUSTOMERS: approval flag, who added them, one name per type
alter table public.customers add column approved   boolean not null default true;
alter table public.customers add column created_by uuid references auth.users(id);
create unique index customers_name_type_uniq on public.customers (lower(name), customer_type);

-- 3. BILLS: customer name as printed, subtotal, discount
alter table public.bills add column customer_name   text;
alter table public.bills add column subtotal        numeric(14,2);
alter table public.bills add column discount        numeric(14,2) not null default 0 check (discount >= 0);
alter table public.bills add column discount_reason text;
alter table public.bills add constraint bills_total_matches
  check (subtotal is null or total = subtotal - discount);
create index bills_customer_idx on public.bills (customer_id);

-- A bill may still only change one way: ACTIVE -> CANCELLED (now also
-- protecting the new columns)
create or replace function public.guard_bill_update()
returns trigger language plpgsql
set search_path = public
as $$
begin
  if old.status = 'ACTIVE' and new.status = 'CANCELLED'
     and new.bill_no = old.bill_no
     and new.total = old.total
     and new.customer_id = old.customer_id
     and new.customer_type = old.customer_type
     and new.payment_mode = old.payment_mode
     and new.bill_time = old.bill_time
     and new.bill_date = old.bill_date
     and new.discount = old.discount
     and new.subtotal is not distinct from old.subtotal
     and new.customer_name is not distinct from old.customer_name then
    return new;
  end if;
  raise exception 'Bills cannot be edited. Cancel it and make a new bill.';
end $$;

-- 4. CUSTOMER LIST for the name box: frequent buyers first
create view public.customer_list with (security_invoker = true) as
select c.id, c.name, c.phone, c.customer_type, c.credit_allowed, c.approved,
       (select count(*) from public.bills b
         where b.customer_id = c.id and b.status = 'ACTIVE'
           and b.bill_date >= public.today_ist() - 90) as bills_90d
from public.customers c
where c.active;

-- 5. MAKE A BILL (version 2)
-- Customer: either an existing customer id, or a NEW name + type typed
-- at the counter (phone optional). A new non-Retail customer added by
-- counter staff is saved as "needs approval" and cannot take credit.
-- Discount: rupees off the whole bill; counter staff limited by the
-- 'max_staff_discount_pct' setting; owner/CMA up to the full amount.
create or replace function public.create_bill_v2(
  p_customer_id         bigint,
  p_payment_mode        text,
  p_items               jsonb,
  p_device              text    default null,
  p_discount            numeric default 0,
  p_discount_reason     text    default null,
  p_new_customer_name   text    default null,
  p_new_customer_type   text    default null,
  p_new_customer_phone  text    default null
)
returns public.bills
language plpgsql security definer
set search_path = public
as $$
declare
  v_role     text := public.my_role();
  v_cust     public.customers;
  v_name     text;
  v_type     text;
  v_fy       text := public.fy_label(now());
  v_seq      int;
  v_bill     public.bills;
  v_item     jsonb;
  v_pid      bigint;
  v_qty      numeric;
  v_rate     numeric;
  v_pids     bigint[]  := '{}';
  v_qtys     numeric[] := '{}';
  v_rates    numeric[] := '{}';
  v_subtotal numeric   := 0;
  v_disc     numeric;
  v_max_pct  numeric;
  i          int;
begin
  if v_role is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;
  if p_payment_mode is null or p_payment_mode not in ('CASH', 'UPI', 'UDHAAR') then
    raise exception 'Payment mode must be CASH, UPI or UDHAAR';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'The bill has no items';
  end if;
  if exists (select 1 from day_closings where close_date = public.today_ist()) then
    raise exception 'Today''s day-end is already closed. Ask the owner to reopen it.';
  end if;

  -- Who is buying?
  if p_customer_id is not null then
    select * into v_cust from customers where id = p_customer_id and active;
    if not found then
      raise exception 'Customer not found or inactive';
    end if;
  else
    v_name := regexp_replace(trim(coalesce(p_new_customer_name, '')), '\s+', ' ', 'g');
    if v_name = '' then
      raise exception 'Choose a customer or type a name';
    end if;
    v_type := coalesce(p_new_customer_type, 'RETAIL');
    if not exists (select 1 from customer_types where code = v_type) then
      raise exception 'Unknown customer type %', v_type;
    end if;
    select * into v_cust from customers
     where lower(name) = lower(v_name) and customer_type = v_type;
    if not found then
      insert into customers (name, phone, customer_type, credit_allowed, approved, created_by)
      values (v_name, nullif(trim(coalesce(p_new_customer_phone, '')), ''), v_type, false,
              (v_type = 'RETAIL' or v_role in ('cma', 'owner')), auth.uid())
      on conflict do nothing
      returning * into v_cust;
      if v_cust.id is null then  -- someone added the same name a moment ago
        select * into v_cust from customers
         where lower(name) = lower(v_name) and customer_type = v_type;
      end if;
    end if;
    if not v_cust.active then
      raise exception 'Customer not found or inactive';
    end if;
  end if;

  if p_payment_mode = 'UDHAAR' and not (v_cust.credit_allowed and v_cust.approved) then
    raise exception 'Udhaar is not allowed for %', v_cust.name;
  end if;

  -- Lines: the database looks up every rate itself
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid  := (v_item ->> 'product_id')::bigint;
    v_qty  := (v_item ->> 'qty')::numeric;
    v_rate := null;
    if v_pid is null then
      raise exception 'A line is missing its product';
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantity must be more than 0';
    end if;
    select cp.rate into v_rate
      from current_prices cp join products p on p.id = cp.product_id
     where cp.product_id = v_pid and cp.customer_type = v_cust.customer_type and p.active;
    if v_rate is null then
      raise exception 'No rate set for product % for customer type %', v_pid, v_cust.customer_type;
    end if;
    v_pids  := v_pids  || v_pid;
    v_qtys  := v_qtys  || v_qty;
    v_rates := v_rates || v_rate;
    v_subtotal := v_subtotal + round(v_qty * v_rate, 2);
  end loop;

  -- Discount rules
  v_disc := round(coalesce(p_discount, 0), 2);
  if v_disc < 0 then
    raise exception 'Discount cannot be negative';
  end if;
  if v_disc > v_subtotal then
    raise exception 'Discount cannot be more than the bill amount';
  end if;
  if v_role = 'staff' then
    select num_value into v_max_pct from settings where key = 'max_staff_discount_pct';
    v_max_pct := coalesce(v_max_pct, 0);
    if v_disc > round(v_subtotal * v_max_pct / 100, 2) then
      raise exception 'Discount above % percent needs the owner or CMA', v_max_pct;
    end if;
  end if;

  -- Bill number (locked counter: no clashes, no gaps)
  insert into bill_counters (fy, last_seq) values (v_fy, 1)
  on conflict (fy) do update set last_seq = bill_counters.last_seq + 1
  returning last_seq into v_seq;

  insert into bills (bill_no, fy, seq, customer_id, customer_type, customer_name,
                     payment_mode, subtotal, discount, discount_reason, total,
                     created_by, device)
  values ('JFM/' || v_fy || '/' || lpad(v_seq::text, 6, '0'), v_fy, v_seq,
          v_cust.id, v_cust.customer_type, v_cust.name,
          p_payment_mode, v_subtotal, v_disc,
          case when v_disc > 0 then nullif(trim(coalesce(p_discount_reason, '')), '') end,
          v_subtotal - v_disc, auth.uid(), p_device)
  returning * into v_bill;

  for i in 1 .. array_length(v_pids, 1) loop
    insert into bill_items (bill_id, product_id, qty, rate)
    values (v_bill.id, v_pids[i], v_qtys[i], v_rates[i]);
    insert into stock_moves (product_id, qty, reason, bill_id, created_by)
    values (v_pids[i], -v_qtys[i], 'SALE', v_bill.id, auth.uid());
  end loop;

  return v_bill;
end $$;

-- Only the new version may be used from now on
revoke execute on function public.create_bill(bigint, text, jsonb, text) from authenticated;
revoke execute on function public.create_bill_v2(bigint, text, jsonb, text, numeric, text, text, text, text) from public, anon;
grant  execute on function public.create_bill_v2(bigint, text, jsonb, text, numeric, text, text, text, text) to authenticated;

revoke all on public.settings from anon;
revoke all on public.customer_list from anon;
