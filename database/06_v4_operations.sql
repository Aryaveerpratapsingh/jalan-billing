-- =====================================================================
--  JFM BILLING - DATABASE v4 (operations)
--  1. Bills that are never lost: client_ref (safe retry), offline_at
--     (bill made on the device while the internet was down; priced at
--     the rate valid at that moment), create_bill_v3.
--  2. Credit (udhaar) ledger: payments, cancellations, balance, ageing,
--     credit limit.
--  3. Returns (part of a bill) and damaged-pack write-offs.
--  4. Schemes: buy X get Y free.
--  5. Products: carton size, category, barcode.
--  6. Salesman: morning load, evening return + hisab.
--  7. Day close counts every cash movement.
--  8. Problem reports, owner alerts, a customer's usual items.
--  Everything new is append-only: nothing can be edited or deleted.
--  Run AFTER 05_v3_types_and_billed_by.sql.
-- =====================================================================

-- 0. New stock movement reasons
alter table public.stock_moves drop constraint stock_moves_reason_check;
alter table public.stock_moves add constraint stock_moves_reason_check check (reason in
  ('OPENING', 'STOCK_IN', 'SALE', 'CANCEL', 'ADJUSTMENT',
   'RETURN', 'DAMAGE', 'SALESMAN_OUT', 'SALESMAN_RETURN'));

-- 1. PRODUCTS, SETTINGS, CUSTOMERS
alter table public.products add column pack_per_carton int check (pack_per_carton is null or pack_per_carton > 1);
alter table public.products add column category text;
alter table public.products add column barcode text;
create unique index products_barcode_uniq on public.products (barcode) where barcode is not null;

insert into public.settings (key, num_value, text_value) values
  ('low_stock_level', 10, null),
  ('big_discount_alert_pct', 3, null),
  ('upi_id', null, null),
  ('upi_name', null, 'Jalan Flour Mills')
on conflict (key) do nothing;

alter table public.customers add column credit_limit numeric(14,2) check (credit_limit is null or credit_limit >= 0);

-- 2. BILLS: safe retry + offline bills + free items
alter table public.bills add column client_ref text;
create unique index bills_client_ref_uniq on public.bills (client_ref) where client_ref is not null;
alter table public.bills add column offline_at timestamptz;

create table public.schemes (
  id               bigint generated always as identity primary key,
  name             text not null,
  product_id       bigint not null references public.products(id),
  customer_type    text references public.customer_types(code),   -- empty = every type
  buy_qty          numeric(12,3) not null check (buy_qty > 0),
  free_product_id  bigint references public.products(id),          -- empty = same product
  free_qty         numeric(12,3) not null check (free_qty > 0),
  valid_from       date not null default public.today_ist(),
  valid_to         date,
  active           boolean not null default true,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now()
);

alter table public.bill_items add column is_free boolean not null default false;
alter table public.bill_items add column scheme_id bigint references public.schemes(id);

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
     and new.billed_by_name is not distinct from old.billed_by_name
     and new.client_ref is not distinct from old.client_ref
     and new.offline_at is not distinct from old.offline_at then
    return new;
  end if;
  raise exception 'Bills cannot be edited. Cancel it and make a new bill.';
end $$;

-- 3. RETURNS AND DAMAGE
create table public.bill_returns (
  id           bigint generated always as identity primary key,
  bill_id      bigint not null references public.bills(id),
  product_id   bigint not null references public.products(id),
  qty          numeric(12,3) not null check (qty > 0),
  amount       numeric(14,2) not null check (amount >= 0),
  refund_mode  text not null check (refund_mode in ('CASH', 'UPI', 'CREDIT')),
  restocked    boolean not null,
  reason       text not null,
  return_date  date not null default public.today_ist(),
  created_by   uuid not null references auth.users(id),
  created_at   timestamptz not null default now()
);
create index bill_returns_bill_idx on public.bill_returns (bill_id);

-- 4. CREDIT LEDGER
create table public.payments (
  id           bigint generated always as identity primary key,
  customer_id  bigint not null references public.customers(id),
  amount       numeric(14,2) not null check (amount > 0),
  mode         text not null check (mode in ('CASH', 'UPI', 'CHEQUE', 'BANK')),
  note         text,
  pay_date     date not null default public.today_ist(),
  created_by   uuid not null references auth.users(id),
  created_at   timestamptz not null default now()
);
create index payments_customer_idx on public.payments (customer_id);

create table public.payment_cancellations (
  payment_id    bigint primary key references public.payments(id),
  reason        text not null,
  cancelled_by  uuid not null references auth.users(id),
  cancelled_at  timestamptz not null default now()
);

-- Balance = credit bills - payments - returns given as credit. Ageing: payments
-- clear the oldest credit bills first.
create view public.customer_ledger with (security_invoker = true) as
with billed as (
  select b.customer_id, b.id as bill_id, b.bill_date, b.total
    from public.bills b
   where b.status = 'ACTIVE' and b.payment_mode = 'UDHAAR'
),
paid as (
  select c.id as customer_id,
         coalesce((select sum(p.amount) from public.payments p
                    where p.customer_id = c.id
                      and not exists (select 1 from public.payment_cancellations x where x.payment_id = p.id)), 0)
       + coalesce((select sum(r.amount) from public.bill_returns r join public.bills b2 on b2.id = r.bill_id
                    where b2.customer_id = c.id and r.refund_mode = 'CREDIT'), 0) as paid
    from public.customers c
),
open_bills as (
  select bl.customer_id, bl.bill_date,
         greatest(0, least(bl.total,
           sum(bl.total) over (partition by bl.customer_id order by bl.bill_date, bl.bill_id) - p.paid)) as due
    from billed bl join paid p using (customer_id)
)
select c.id as customer_id, c.name, c.customer_type, c.phone, c.credit_allowed, c.credit_limit, c.active,
       coalesce((select sum(total) from billed where customer_id = c.id), 0) as credit_billed,
       p.paid as paid_or_returned,
       coalesce((select sum(total) from billed where customer_id = c.id), 0) - p.paid as balance,
       coalesce((select sum(due) from open_bills o where o.customer_id = c.id and public.today_ist() - o.bill_date <= 30), 0) as due_0_30,
       coalesce((select sum(due) from open_bills o where o.customer_id = c.id and public.today_ist() - o.bill_date between 31 and 60), 0) as due_31_60,
       coalesce((select sum(due) from open_bills o where o.customer_id = c.id and public.today_ist() - o.bill_date between 61 and 90), 0) as due_61_90,
       coalesce((select sum(due) from open_bills o where o.customer_id = c.id and public.today_ist() - o.bill_date > 90), 0) as due_over_90,
       (select min(bill_date) from open_bills o where o.customer_id = c.id and o.due > 0) as oldest_due_date,
       (select max(pay_date) from public.payments p2 where p2.customer_id = c.id
         and not exists (select 1 from public.payment_cancellations x where x.payment_id = p2.id)) as last_payment_date
  from public.customers c join paid p on p.customer_id = c.id;

-- 5. SALESMAN
create table public.salesmen (
  id          bigint generated always as identity primary key,
  name        text not null,
  phone       text,
  rate_type   text not null default 'RETAIL' references public.customer_types(code),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index salesmen_name_uniq on public.salesmen (lower(name));

create table public.trips (
  id           bigint generated always as identity primary key,
  salesman_id  bigint not null references public.salesmen(id),
  trip_date    date not null default public.today_ist(),
  created_by   uuid not null references auth.users(id),
  created_at   timestamptz not null default now()
);
create table public.trip_moves (
  id          bigint generated always as identity primary key,
  trip_id     bigint not null references public.trips(id),
  product_id  bigint not null references public.products(id),
  qty         numeric(12,3) not null check (qty > 0),
  kind        text not null check (kind in ('OUT', 'RETURN')),
  created_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now()
);
create index trip_moves_trip_idx on public.trip_moves (trip_id);
create table public.trip_settlements (
  trip_id         bigint primary key references public.trips(id),
  expected_value  numeric(14,2) not null,
  cash            numeric(14,2) not null default 0 check (cash >= 0),
  upi             numeric(14,2) not null default 0 check (upi >= 0),
  credit_amount   numeric(14,2) not null default 0 check (credit_amount >= 0),
  credit_details  text,
  difference      numeric(14,2) generated always as (cash + upi + credit_amount - expected_value) stored,
  note            text,
  settled_by      uuid not null references auth.users(id),
  settled_at      timestamptz not null default now()
);

-- 6. DAY CLOSE: every cash movement
alter table public.day_closings add column cash_bills     numeric(14,2) not null default 0;
alter table public.day_closings add column cash_payments  numeric(14,2) not null default 0;
alter table public.day_closings add column cash_refunds   numeric(14,2) not null default 0;
alter table public.day_closings add column salesman_cash  numeric(14,2) not null default 0;

-- 7. PROBLEM REPORTS
create table public.problem_reports (
  id            bigint generated always as identity primary key,
  created_by    uuid not null default auth.uid() references auth.users(id),
  reporter_name text,
  message       text not null check (length(trim(message)) > 0),
  screen        text,
  device_info   text,
  app_version   text,
  details       jsonb,
  status        text not null default 'OPEN' check (status in ('OPEN', 'FIXED')),
  created_at    timestamptz not null default now()
);

-- 8. APPEND-ONLY LOCKS (no editing or deleting money records)
create trigger payments_no_delete      before delete on public.payments              for each row execute function public.block_delete();
create trigger payments_no_update      before update on public.payments              for each row execute function public.block_update();
create trigger paycancel_no_delete     before delete on public.payment_cancellations for each row execute function public.block_delete();
create trigger paycancel_no_update     before update on public.payment_cancellations for each row execute function public.block_update();
create trigger returns_no_delete       before delete on public.bill_returns          for each row execute function public.block_delete();
create trigger returns_no_update       before update on public.bill_returns          for each row execute function public.block_update();
create trigger trips_no_delete         before delete on public.trips                 for each row execute function public.block_delete();
create trigger trips_no_update         before update on public.trips                 for each row execute function public.block_update();
create trigger trip_moves_no_delete    before delete on public.trip_moves            for each row execute function public.block_delete();
create trigger trip_moves_no_update    before update on public.trip_moves            for each row execute function public.block_update();
create trigger settlements_no_delete   before delete on public.trip_settlements      for each row execute function public.block_delete();
create trigger settlements_no_update   before update on public.trip_settlements      for each row execute function public.block_update();
create trigger schemes_no_delete       before delete on public.schemes               for each row execute function public.block_delete();
create trigger salesmen_no_delete      before delete on public.salesmen              for each row execute function public.block_delete();
create trigger problems_no_delete      before delete on public.problem_reports       for each row execute function public.block_delete();

-- 9. WHO CAN READ / WRITE
alter table public.schemes               enable row level security;
alter table public.bill_returns          enable row level security;
alter table public.payments              enable row level security;
alter table public.payment_cancellations enable row level security;
alter table public.salesmen              enable row level security;
alter table public.trips                 enable row level security;
alter table public.trip_moves            enable row level security;
alter table public.trip_settlements      enable row level security;
alter table public.problem_reports       enable row level security;

create policy "staff read schemes"       on public.schemes               for select to authenticated using (public.my_role() is not null);
create policy "boss add schemes"         on public.schemes               for insert to authenticated with check (public.my_role() in ('cma', 'owner'));
create policy "boss edit schemes"        on public.schemes               for update to authenticated using (public.my_role() in ('cma', 'owner')) with check (public.my_role() in ('cma', 'owner'));
create policy "staff read returns"       on public.bill_returns          for select to authenticated using (public.my_role() is not null);
create policy "staff read payments"      on public.payments              for select to authenticated using (public.my_role() is not null);
create policy "staff read pay cancels"   on public.payment_cancellations for select to authenticated using (public.my_role() is not null);
create policy "staff read salesmen"      on public.salesmen              for select to authenticated using (public.my_role() is not null);
create policy "boss add salesmen"        on public.salesmen              for insert to authenticated with check (public.my_role() in ('cma', 'owner'));
create policy "boss edit salesmen"       on public.salesmen              for update to authenticated using (public.my_role() in ('cma', 'owner')) with check (public.my_role() in ('cma', 'owner'));
create policy "staff read trips"         on public.trips                 for select to authenticated using (public.my_role() is not null);
create policy "staff read trip moves"    on public.trip_moves            for select to authenticated using (public.my_role() is not null);
create policy "staff read settlements"   on public.trip_settlements      for select to authenticated using (public.my_role() is not null);
create policy "staff send problems"      on public.problem_reports       for insert to authenticated with check (public.my_role() is not null and created_by = auth.uid());
create policy "see own or all problems"  on public.problem_reports       for select to authenticated using (created_by = auth.uid() or public.my_role() in ('cma', 'owner'));
create policy "boss marks problems"      on public.problem_reports       for update to authenticated using (public.my_role() in ('cma', 'owner')) with check (public.my_role() in ('cma', 'owner'));

-- 10. MAKE A BILL (v3): safe to retry, works for bills made offline, applies schemes,
--     checks the credit limit
create or replace function public.create_bill_v3(
  p_customer_id         bigint,
  p_payment_mode        text,
  p_items               jsonb,
  p_device              text        default null,
  p_discount            numeric     default 0,
  p_discount_reason     text        default null,
  p_new_customer_name   text        default null,
  p_new_customer_type   text        default null,
  p_new_customer_phone  text        default null,
  p_client_ref          text        default null,
  p_offline_at          timestamptz default null
)
returns public.bills
language plpgsql security definer
set search_path = public
as $$
declare
  v_role     text := public.my_role();
  v_at       timestamptz := coalesce(p_offline_at, now());
  v_day      date := (coalesce(p_offline_at, now()) at time zone 'Asia/Kolkata')::date;
  v_cust     public.customers;
  v_name     text;
  v_type     text;
  v_fy       text := public.fy_label(coalesce(p_offline_at, now()));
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
  v_balance  numeric;
  s          record;
  v_sets     numeric;
  i          int;
begin
  if v_role is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;

  -- Same bill sent twice (e.g. the internet dropped after saving): return the first one
  if p_client_ref is not null then
    select * into v_bill from bills where client_ref = p_client_ref;
    if found then
      return v_bill;
    end if;
  end if;

  if p_offline_at is not null and (p_offline_at > now() + interval '5 minutes' or p_offline_at < now() - interval '18 hours') then
    raise exception 'Offline bill is too old to send. Ask the owner.';
  end if;
  if p_payment_mode is null or p_payment_mode not in ('CASH', 'UPI', 'UDHAAR') then
    raise exception 'Payment mode must be CASH, UPI or UDHAAR';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'The bill has no items';
  end if;
  if exists (select 1 from day_closings where close_date = v_day) then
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
    select * into v_cust from customers where lower(name) = lower(v_name) and customer_type = v_type;
    if not found then
      insert into customers (name, phone, customer_type, credit_allowed, approved, created_by)
      values (v_name, nullif(trim(coalesce(p_new_customer_phone, '')), ''), v_type, false,
              (v_type = 'RETAIL' or v_role in ('cma', 'owner')), auth.uid())
      on conflict do nothing
      returning * into v_cust;
      if v_cust.id is null then
        select * into v_cust from customers where lower(name) = lower(v_name) and customer_type = v_type;
      end if;
    end if;
    if not v_cust.active then
      raise exception 'Customer not found or inactive';
    end if;
  end if;

  if p_payment_mode = 'UDHAAR' and not (v_cust.credit_allowed and v_cust.approved) then
    raise exception 'Udhaar is not allowed for %', v_cust.name;
  end if;

  -- Lines: rate valid at the moment of the bill (for offline bills: when it was made)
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
    select pr.rate into v_rate
      from prices pr join products p on p.id = pr.product_id
     where pr.product_id = v_pid and pr.customer_type = v_cust.customer_type and p.active
       and pr.effective_from <= v_at
     order by pr.effective_from desc
     limit 1;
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

  -- Credit limit (counter staff cannot go over it; owner / CMA can)
  if p_payment_mode = 'UDHAAR' and v_cust.credit_limit is not null and v_role = 'staff' then
    select balance into v_balance from customer_ledger where customer_id = v_cust.id;
    if coalesce(v_balance, 0) + (v_subtotal - v_disc) > v_cust.credit_limit then
      raise exception 'Credit limit crossed for %: limit %, already due %', v_cust.name, v_cust.credit_limit, coalesce(v_balance, 0);
    end if;
  end if;

  -- Bill number (locked counter: no clashes, no gaps)
  insert into bill_counters (fy, last_seq) values (v_fy, 1)
  on conflict (fy) do update set last_seq = bill_counters.last_seq + 1
  returning last_seq into v_seq;

  insert into bills (bill_no, fy, seq, bill_date, customer_id, customer_type, customer_name,
                     payment_mode, subtotal, discount, discount_reason, total,
                     created_by, billed_by_name, device, client_ref, offline_at)
  values ('JFM/' || v_fy || '/' || lpad(v_seq::text, 6, '0'), v_fy, v_seq, v_day,
          v_cust.id, v_cust.customer_type, v_cust.name,
          p_payment_mode, v_subtotal, v_disc,
          case when v_disc > 0 then nullif(trim(coalesce(p_discount_reason, '')), '') end,
          v_subtotal - v_disc, auth.uid(),
          (select full_name from profiles where id = auth.uid()), p_device,
          p_client_ref, p_offline_at)
  returning * into v_bill;

  for i in 1 .. array_length(v_pids, 1) loop
    insert into bill_items (bill_id, product_id, qty, rate)
    values (v_bill.id, v_pids[i], v_qtys[i], v_rates[i]);
    insert into stock_moves (product_id, qty, reason, bill_id, created_by)
    values (v_pids[i], -v_qtys[i], 'SALE', v_bill.id, auth.uid());

    -- Schemes: for every "buy" quantity, add the free quantity at rate 0
    for s in select * from schemes
              where active and product_id = v_pids[i]
                and (customer_type is null or customer_type = v_cust.customer_type)
                and valid_from <= v_day and (valid_to is null or valid_to >= v_day) loop
      v_sets := floor(v_qtys[i] / s.buy_qty);
      if v_sets > 0 then
        insert into bill_items (bill_id, product_id, qty, rate, is_free, scheme_id)
        values (v_bill.id, coalesce(s.free_product_id, s.product_id), v_sets * s.free_qty, 0, true, s.id);
        insert into stock_moves (product_id, qty, reason, bill_id, created_by, note)
        values (coalesce(s.free_product_id, s.product_id), -(v_sets * s.free_qty), 'SALE', v_bill.id, auth.uid(), 'Free: ' || s.name);
      end if;
    end loop;
  end loop;

  return v_bill;
end $$;

-- 11. RETURN ITEMS FROM A BILL (owner / CMA). Refund = what the customer actually
--     paid for those packs (after the bill discount).
create or replace function public.return_items(p_bill_id bigint, p_items jsonb, p_reason text,
                                               p_refund_mode text, p_restock boolean)
returns setof public.bill_returns
language plpgsql security definer
set search_path = public
as $$
declare
  v_role  text := public.my_role();
  v_bill  public.bills;
  v_item  jsonb;
  v_pid   bigint;
  v_qty   numeric;
  v_sold  numeric;
  v_rate  numeric;
  v_done  numeric;
  v_ret   public.bill_returns;
begin
  if v_role is null or v_role not in ('cma', 'owner') then
    raise exception 'Only the CMA or owner can take back items';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required';
  end if;
  if p_refund_mode is null or p_refund_mode not in ('CASH', 'UPI', 'CREDIT') then
    raise exception 'Refund must be CASH, UPI or CREDIT';
  end if;
  if exists (select 1 from day_closings where close_date = public.today_ist()) then
    raise exception 'Today''s day-end is already closed. Ask the owner to reopen it.';
  end if;
  select * into v_bill from bills where id = p_bill_id;
  if not found or v_bill.status <> 'ACTIVE' then
    raise exception 'Bill not found or cancelled';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose what is coming back';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item ->> 'product_id')::bigint;
    v_qty := (v_item ->> 'qty')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantity must be more than 0';
    end if;
    select sum(qty), max(rate) into v_sold, v_rate from bill_items
     where bill_id = p_bill_id and product_id = v_pid and not is_free;
    select coalesce(sum(qty), 0) into v_done from bill_returns where bill_id = p_bill_id and product_id = v_pid;
    if v_sold is null or v_qty > v_sold - v_done then
      raise exception 'Cannot take back more than was sold on this bill';
    end if;
    insert into bill_returns (bill_id, product_id, qty, amount, refund_mode, restocked, reason, created_by)
    values (p_bill_id, v_pid, v_qty,
            round(v_qty * v_rate * case when coalesce(v_bill.subtotal, 0) > 0 then v_bill.total / v_bill.subtotal else 1 end, 2),
            p_refund_mode, coalesce(p_restock, false), trim(p_reason), auth.uid())
    returning * into v_ret;
    if coalesce(p_restock, false) then
      insert into stock_moves (product_id, qty, reason, bill_id, note, created_by)
      values (v_pid, v_qty, 'RETURN', p_bill_id, 'Returned: ' || trim(p_reason), auth.uid());
    end if;
    return next v_ret;
  end loop;
end $$;

-- DAMAGED PACKS in the shop (any staff, reason required; shows in owner alerts)
create or replace function public.record_damage(p_product_id bigint, p_qty numeric, p_reason text)
returns public.stock_moves
language plpgsql security definer
set search_path = public
as $$
declare
  v_move public.stock_moves;
begin
  if public.my_role() is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be more than 0';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required';
  end if;
  if not exists (select 1 from products where id = p_product_id) then
    raise exception 'Product not found';
  end if;
  insert into stock_moves (product_id, qty, reason, note, created_by)
  values (p_product_id, -p_qty, 'DAMAGE', trim(p_reason), auth.uid())
  returning * into v_move;
  return v_move;
end $$;

-- 12. PAYMENTS RECEIVED (any staff) and cancelling one (owner / CMA)
create or replace function public.record_payment(p_customer_id bigint, p_amount numeric, p_mode text, p_note text default null)
returns public.payments
language plpgsql security definer
set search_path = public
as $$
declare
  v_pay public.payments;
begin
  if public.my_role() is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be more than 0';
  end if;
  if p_mode is null or p_mode not in ('CASH', 'UPI', 'CHEQUE', 'BANK') then
    raise exception 'Payment mode must be CASH, UPI, CHEQUE or BANK';
  end if;
  if not exists (select 1 from customers where id = p_customer_id) then
    raise exception 'Customer not found';
  end if;
  if exists (select 1 from day_closings where close_date = public.today_ist()) then
    raise exception 'Today''s day-end is already closed. Ask the owner to reopen it.';
  end if;
  insert into payments (customer_id, amount, mode, note, created_by)
  values (p_customer_id, round(p_amount, 2), p_mode, nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning * into v_pay;
  return v_pay;
end $$;

create or replace function public.cancel_payment(p_payment_id bigint, p_reason text)
returns public.payment_cancellations
language plpgsql security definer
set search_path = public
as $$
declare
  v_pay public.payments;
  v_row public.payment_cancellations;
begin
  if public.my_role() is null or public.my_role() not in ('cma', 'owner') then
    raise exception 'Only the CMA or owner can cancel a payment';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required';
  end if;
  select * into v_pay from payments where id = p_payment_id;
  if not found then
    raise exception 'Payment not found';
  end if;
  if exists (select 1 from day_closings where close_date = v_pay.pay_date) then
    raise exception 'That day is already closed. Ask the owner to reopen it first.';
  end if;
  insert into payment_cancellations (payment_id, reason, cancelled_by)
  values (p_payment_id, trim(p_reason), auth.uid())
  returning * into v_row;
  return v_row;
end $$;

-- 13. SALESMAN: morning load (adds to today's open trip) and evening hisab
create or replace function public.trip_load(p_salesman_id bigint, p_items jsonb)
returns public.trips
language plpgsql security definer
set search_path = public
as $$
declare
  v_trip public.trips;
  v_item jsonb;
  v_pid  bigint;
  v_qty  numeric;
begin
  if public.my_role() is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;
  if not exists (select 1 from salesmen where id = p_salesman_id and active) then
    raise exception 'Salesman not found';
  end if;
  if exists (select 1 from day_closings where close_date = public.today_ist()) then
    raise exception 'Today''s day-end is already closed. Ask the owner to reopen it.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'The load has no items';
  end if;
  select t.* into v_trip from trips t
   where t.salesman_id = p_salesman_id and t.trip_date = public.today_ist()
     and not exists (select 1 from trip_settlements x where x.trip_id = t.id)
   order by t.id desc limit 1;
  if not found then
    insert into trips (salesman_id, created_by) values (p_salesman_id, auth.uid()) returning * into v_trip;
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item ->> 'product_id')::bigint;
    v_qty := (v_item ->> 'qty')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantity must be more than 0';
    end if;
    if not exists (select 1 from products where id = v_pid and active) then
      raise exception 'Product not found or inactive';
    end if;
    insert into trip_moves (trip_id, product_id, qty, kind, created_by) values (v_trip.id, v_pid, v_qty, 'OUT', auth.uid());
    insert into stock_moves (product_id, qty, reason, note, created_by)
    values (v_pid, -v_qty, 'SALESMAN_OUT', 'Trip ' || v_trip.id, auth.uid());
  end loop;
  return v_trip;
end $$;

create or replace function public.trip_settle(p_trip_id bigint, p_returns jsonb, p_cash numeric, p_upi numeric,
                                              p_credit numeric, p_credit_details text default null, p_note text default null)
returns public.trip_settlements
language plpgsql security definer
set search_path = public
as $$
declare
  v_trip     public.trips;
  v_type     text;
  v_item     jsonb;
  v_pid      bigint;
  v_qty      numeric;
  v_out      numeric;
  v_expected numeric := 0;
  r          record;
  v_rate     numeric;
  v_row      public.trip_settlements;
begin
  if public.my_role() is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;
  select * into v_trip from trips where id = p_trip_id;
  if not found then
    raise exception 'Trip not found';
  end if;
  if exists (select 1 from trip_settlements where trip_id = p_trip_id) then
    raise exception 'This trip is already settled';
  end if;
  if exists (select 1 from day_closings where close_date = public.today_ist()) then
    raise exception 'Today''s day-end is already closed. Ask the owner to reopen it.';
  end if;
  if coalesce(p_cash, 0) < 0 or coalesce(p_upi, 0) < 0 or coalesce(p_credit, 0) < 0 then
    raise exception 'Amounts cannot be negative';
  end if;
  select rate_type into v_type from salesmen where id = v_trip.salesman_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_returns, '[]'::jsonb)) loop
    v_pid := (v_item ->> 'product_id')::bigint;
    v_qty := (v_item ->> 'qty')::numeric;
    if v_qty is null or v_qty < 0 then
      raise exception 'Quantity cannot be negative';
    end if;
    continue when v_qty = 0;
    select coalesce(sum(qty), 0) into v_out from trip_moves where trip_id = p_trip_id and product_id = v_pid and kind = 'OUT';
    if v_qty > v_out then
      raise exception 'Cannot return more than was loaded';
    end if;
    insert into trip_moves (trip_id, product_id, qty, kind, created_by) values (p_trip_id, v_pid, v_qty, 'RETURN', auth.uid());
    insert into stock_moves (product_id, qty, reason, note, created_by)
    values (v_pid, v_qty, 'SALESMAN_RETURN', 'Trip ' || p_trip_id, auth.uid());
  end loop;

  -- Sold = loaded - returned, valued at the salesman's rate type
  for r in select product_id,
                  sum(case when kind = 'OUT' then qty else -qty end) as sold
             from trip_moves where trip_id = p_trip_id group by product_id loop
    if r.sold > 0 then
      select rate into v_rate from current_prices where product_id = r.product_id and customer_type = v_type;
      if v_rate is null then
        raise exception 'No rate set for product % for customer type %', r.product_id, v_type;
      end if;
      v_expected := v_expected + round(r.sold * v_rate, 2);
    end if;
  end loop;

  insert into trip_settlements (trip_id, expected_value, cash, upi, credit_amount, credit_details, note, settled_by)
  values (p_trip_id, v_expected, round(coalesce(p_cash, 0), 2), round(coalesce(p_upi, 0), 2), round(coalesce(p_credit, 0), 2),
          nullif(trim(coalesce(p_credit_details, '')), ''), nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning * into v_row;
  return v_row;
end $$;

-- 14. CLOSE THE DAY (v2): expected cash = cash bills + cash payments received
--     + salesman cash - cash refunds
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
  v_closing  public.day_closings;
begin
  if public.my_role() is null then
    raise exception 'Not allowed: please log in with an active staff account';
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

  insert into day_closings (close_date, bills_count, expected_cash, counted_cash, upi_total, udhaar_total,
                            note, closed_by, cash_bills, cash_payments, cash_refunds, salesman_cash)
  values (v_day, v_count, v_bills + v_payments + v_salesman - v_refunds, p_counted_cash, v_upi, v_udhaar,
          p_note, auth.uid(), v_bills, v_payments, v_refunds, v_salesman)
  returning * into v_closing;
  return v_closing;
end $$;

-- 15. A CUSTOMER'S USUAL ITEMS (last 90 days, most often first)
create or replace function public.usual_items(p_customer_id bigint)
returns table (product_id bigint, times bigint, qty numeric)
language sql stable
set search_path = public
as $$
  select bi.product_id, count(distinct b.id), sum(bi.qty)
    from bill_items bi join bills b on b.id = bi.bill_id
   where b.customer_id = p_customer_id and b.status = 'ACTIVE' and not bi.is_free
     and b.bill_date >= public.today_ist() - 90
   group by bi.product_id
   order by 2 desc, 3 desc
   limit 8
$$;

-- 16. OWNER ALERTS (last 7 days unless said otherwise)
create view public.owner_alerts with (security_invoker = true) as
select 'CANCELLED_BILL' as kind, b.cancelled_at as at, b.bill_no as title,
       coalesce(b.customer_name, '') || ' · ' || coalesce(b.cancel_reason, '') as detail, b.total as amount
  from public.bills b where b.status = 'CANCELLED' and b.cancelled_at > now() - interval '7 days'
union all
select 'BIG_DISCOUNT', b.bill_time, b.bill_no,
       coalesce(b.customer_name, '') || ' · ' || coalesce(b.billed_by_name, '') || ' · ' || coalesce(b.discount_reason, ''), b.discount
  from public.bills b
 where b.status = 'ACTIVE' and b.discount > 0 and b.subtotal > 0 and b.bill_time > now() - interval '7 days'
   and b.discount * 100 / b.subtotal >= coalesce((select num_value from public.settings where key = 'big_discount_alert_pct'), 3)
union all
select 'CASH_SHORT', d.closed_at, d.close_date::text, coalesce(d.note, ''), d.difference
  from public.day_closings d where d.difference < 0 and d.close_date > public.today_ist() - 30
union all
select 'SALESMAN_SHORT', s.settled_at, m.name, coalesce(s.note, ''), s.difference
  from public.trip_settlements s join public.trips t on t.id = s.trip_id join public.salesmen m on m.id = t.salesman_id
 where s.difference < 0 and s.settled_at > now() - interval '30 days'
union all
select 'LOW_STOCK', now(), so.name || ' ' || so.pack_size, '', so.qty
  from public.stock_on_hand so join public.products p on p.id = so.product_id
 where p.active and so.qty <= coalesce((select num_value from public.settings where key = 'low_stock_level'), 10)
union all
select 'PENDING_CUSTOMER', c.created_at, c.name, c.customer_type, null
  from public.customers c where c.active and not c.approved
union all
select 'PROBLEM_REPORT', r.created_at, coalesce(r.reporter_name, ''), r.message, null
  from public.problem_reports r where r.status = 'OPEN'
union all
select 'DAMAGE', m.created_at, p.name || ' ' || p.pack_size, coalesce(m.note, ''), -m.qty
  from public.stock_moves m join public.products p on p.id = m.product_id
 where m.reason = 'DAMAGE' and m.created_at > now() - interval '7 days'
union all
select 'RETURN', r.created_at, b.bill_no, p.name || ' ' || p.pack_size || ' · ' || r.reason, r.amount
  from public.bill_returns r join public.bills b on b.id = r.bill_id join public.products p on p.id = r.product_id
 where r.created_at > now() - interval '7 days'
union all
select 'LATE_SYNC', b.bill_time, b.bill_no, coalesce(b.customer_name, '') || ' · ' || coalesce(b.billed_by_name, ''), b.total
  from public.bills b where b.offline_at is not null and b.bill_time > now() - interval '7 days'
union all
select 'CREDIT_OVER_LIMIT', now(), l.name, '', l.balance
  from public.customer_ledger l where l.active and l.credit_limit is not null and l.balance > l.credit_limit
union all
select 'OVERDUE_90', now(), l.name, '', l.due_over_90
  from public.customer_ledger l where l.due_over_90 > 0;

-- 17. GRANTS: signed-in staff press the buttons; logged-out visitors get nothing
revoke execute on function public.create_bill_v2(bigint, text, jsonb, text, numeric, text, text, text, text) from authenticated;
revoke execute on function public.create_bill_v3(bigint, text, jsonb, text, numeric, text, text, text, text, text, timestamptz) from public, anon;
grant  execute on function public.create_bill_v3(bigint, text, jsonb, text, numeric, text, text, text, text, text, timestamptz) to authenticated;
revoke execute on function public.return_items(bigint, jsonb, text, text, boolean) from public, anon;
grant  execute on function public.return_items(bigint, jsonb, text, text, boolean) to authenticated;
revoke execute on function public.record_damage(bigint, numeric, text) from public, anon;
grant  execute on function public.record_damage(bigint, numeric, text) to authenticated;
revoke execute on function public.record_payment(bigint, numeric, text, text) from public, anon;
grant  execute on function public.record_payment(bigint, numeric, text, text) to authenticated;
revoke execute on function public.cancel_payment(bigint, text) from public, anon;
grant  execute on function public.cancel_payment(bigint, text) to authenticated;
revoke execute on function public.trip_load(bigint, jsonb) from public, anon;
grant  execute on function public.trip_load(bigint, jsonb) to authenticated;
revoke execute on function public.trip_settle(bigint, jsonb, numeric, numeric, numeric, text, text) from public, anon;
grant  execute on function public.trip_settle(bigint, jsonb, numeric, numeric, numeric, text, text) to authenticated;
revoke execute on function public.usual_items(bigint) from public, anon;
grant  execute on function public.usual_items(bigint) to authenticated;
revoke all on public.schemes, public.bill_returns, public.payments, public.payment_cancellations, public.salesmen,
              public.trips, public.trip_moves, public.trip_settlements, public.problem_reports,
              public.customer_ledger, public.owner_alerts from anon;
