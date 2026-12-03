-- =====================================================================
--  JFM BILLING - DATABASE v3
--  Adds: customer types with English + Hindi names that the owner/CMA
--  can add, rename, remove (hide) and restore; owner/CMA customer edits
--  stay consistent with types; every bill stores the name of who made it.
--  Run AFTER 04_v2_discount_and_customers.sql.
-- =====================================================================

-- 1. CUSTOMER TYPES: Hindi name, active flag, unique names
alter table public.customer_types add column name_hi    text;
alter table public.customer_types add column active     boolean not null default true;
alter table public.customer_types add column created_at timestamptz not null default now();

insert into public.customer_types (code, name, name_hi, sort_order) values
  ('RETAIL',      'Retail',      'खुदरा',      1),
  ('UPPER_BAZAR', 'Upper Bazar', 'अपर बाज़ार', 2),
  ('DISTRIBUTOR', 'Distributor', 'वितरक',      3),
  ('PANDRA',      'Pandra Shop', 'पंडरा दुकान', 4)
on conflict (code) do update
  set name = excluded.name, name_hi = excluded.name_hi, sort_order = excluded.sort_order;

create unique index customer_types_name_uniq on public.customer_types (lower(name));

-- Rename / remove / restore: owner or CMA only. Removing a type only hides it;
-- old bills keep it. A type that still has active customers cannot be removed.
create or replace function public.guard_customer_type()
returns trigger language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  if new.code <> old.code then
    raise exception 'A customer type code cannot be changed';
  end if;
  new.name    := regexp_replace(trim(coalesce(new.name, '')), '\s+', ' ', 'g');
  new.name_hi := nullif(trim(coalesce(new.name_hi, '')), '');
  if new.name = '' then
    raise exception 'Customer type name is required';
  end if;
  if old.active and not new.active then
    select count(*) into n from customers where customer_type = old.code and active;
    if n > 0 then
      raise exception 'This customer type still has % active customers. Move them to another type first.', n;
    end if;
  end if;
  return new;
end $$;

create trigger customer_types_guard before update on public.customer_types
  for each row execute function public.guard_customer_type();

create policy "cma/owner edit customer types" on public.customer_types for update to authenticated
  using (public.my_role() in ('cma', 'owner')) with check (public.my_role() in ('cma', 'owner'));

-- An active customer must belong to an active type
create or replace function public.guard_customer_type_active()
returns trigger language plpgsql
set search_path = public
as $$
begin
  if new.active and not exists (select 1 from customer_types where code = new.customer_type and active) then
    raise exception 'That customer type has been removed';
  end if;
  return new;
end $$;

create trigger customers_type_active before insert or update on public.customers
  for each row execute function public.guard_customer_type_active();

-- ADD A CUSTOMER TYPE (owner or CMA). Its rates start as a copy of another
-- type's current rates, so billing works straight away.
create or replace function public.add_customer_type(p_name text, p_name_hi text, p_copy_rates_from text)
returns public.customer_types
language plpgsql security definer
set search_path = public
as $$
declare
  v_role  text := public.my_role();
  v_name  text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_hi    text := nullif(trim(coalesce(p_name_hi, '')), '');
  v_base  text;
  v_code  text;
  n       int := 1;
  v_row   public.customer_types;
begin
  if v_role is null or v_role not in ('cma', 'owner') then
    raise exception 'Only the CMA or owner can change customer types';
  end if;
  if v_name = '' or v_hi is null then
    raise exception 'Customer type name is required in English and Hindi';
  end if;
  if exists (select 1 from customer_types where lower(name) = lower(v_name)) then
    raise exception 'A customer type with this name already exists';
  end if;
  if p_copy_rates_from is null or not exists (select 1 from customer_types where code = p_copy_rates_from) then
    raise exception 'Choose which type to copy rates from';
  end if;

  v_base := upper(trim(both '_' from regexp_replace(v_name, '[^A-Za-z0-9]+', '_', 'g')));
  if v_base = '' then
    v_base := 'TYPE';
  end if;
  v_code := v_base;
  while exists (select 1 from customer_types where code = v_code) loop
    n := n + 1;
    v_code := v_base || '_' || n;
  end loop;

  insert into customer_types (code, name, name_hi, sort_order, active)
  values (v_code, v_name, v_hi, (select coalesce(max(sort_order), 0) + 1 from customer_types), true)
  returning * into v_row;

  insert into prices (product_id, customer_type, rate, set_by)
  select cp.product_id, v_code, cp.rate, auth.uid()
    from current_prices cp
   where cp.customer_type = p_copy_rates_from;

  return v_row;
end $$;

revoke execute on function public.add_customer_type(text, text, text) from public, anon;
grant  execute on function public.add_customer_type(text, text, text) to authenticated;

-- 2. BILLS: who made it (name as it was that day)
alter table public.bills add column billed_by_name text;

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
     and new.customer_name is not distinct from old.customer_name
     and new.created_by is not distinct from old.created_by
     and new.billed_by_name is not distinct from old.billed_by_name then
    return new;
  end if;
  raise exception 'Bills cannot be edited. Cancel it and make a new bill.';
end $$;

-- 3. MAKE A BILL (v2, updated): saves who made it; new customers only under active types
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
    if not exists (select 1 from customer_types where code = v_type and active) then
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
                     created_by, billed_by_name, device)
  values ('JFM/' || v_fy || '/' || lpad(v_seq::text, 6, '0'), v_fy, v_seq,
          v_cust.id, v_cust.customer_type, v_cust.name,
          p_payment_mode, v_subtotal, v_disc,
          case when v_disc > 0 then nullif(trim(coalesce(p_discount_reason, '')), '') end,
          v_subtotal - v_disc, auth.uid(),
          (select full_name from profiles where id = auth.uid()), p_device)
  returning * into v_bill;

  for i in 1 .. array_length(v_pids, 1) loop
    insert into bill_items (bill_id, product_id, qty, rate)
    values (v_bill.id, v_pids[i], v_qtys[i], v_rates[i]);
    insert into stock_moves (product_id, qty, reason, bill_id, created_by)
    values (v_pids[i], -v_qtys[i], 'SALE', v_bill.id, auth.uid());
  end loop;

  return v_bill;
end $$;
