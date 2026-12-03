-- =====================================================================
--  JFM BILLING - LAYER 1: THE DATABASE (the "registers")
--
--  HOW TO USE: Supabase > SQL Editor > New query > paste this whole
--  file > Run. Run it ONCE on a fresh project.
--
--  What this file creates, in plain English:
--    1. Registers (tables): products, customers, rates, bills, bill items,
--       stock movements, day closings, staff logins.
--    2. Rules: who can see what, who can change rates, and that bills
--       can never be deleted or edited (only cancelled with a reason).
--    3. Buttons the app will press (functions): make a bill, cancel a
--       bill, add stock, change a rate, close the day.
--
--  Key design choice: the counter app NEVER sends a price. It only sends
--  "which customer, which products, how many". The database looks up the
--  correct rate itself. So a wrong or edited rate can't enter a bill.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. HELPERS
-- ---------------------------------------------------------------------

-- Financial year label in Indian format (April-March), e.g. '26-27'
create or replace function public.fy_label(ts timestamptz default now())
returns text
language sql stable
set search_path = public
as $$
  select case
    when extract(month from (ts at time zone 'Asia/Kolkata')) >= 4
      then to_char(ts at time zone 'Asia/Kolkata', 'YY') || '-' ||
           to_char((ts at time zone 'Asia/Kolkata') + interval '1 year', 'YY')
    else to_char((ts at time zone 'Asia/Kolkata') - interval '1 year', 'YY') || '-' ||
         to_char(ts at time zone 'Asia/Kolkata', 'YY')
  end
$$;

-- Today's date in India (not UTC)
create or replace function public.today_ist()
returns date
language sql stable
set search_path = public
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;


-- ---------------------------------------------------------------------
-- 1. REGISTERS (TABLES)
-- ---------------------------------------------------------------------

-- Staff logins and their role: staff (counter), cma, owner
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  role        text not null check (role in ('staff', 'cma', 'owner')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- The 4 customer types. Each has its own rate column.
create table public.customer_types (
  code        text primary key,
  name        text not null,
  sort_order  int not null
);

insert into public.customer_types (code, name, sort_order) values
  ('UPPER_BAZAR', 'Upper Bazar',      1),
  ('DISTRIBUTOR', 'Distributor',      2),
  ('PANDRA',      'Pandra shop',      3),
  ('RETAIL',      'Retail (walk-in)', 4);

-- Products sold at the dukaan
create table public.products (
  id          bigint generated always as identity primary key,
  name        text not null,              -- e.g. 'Besan'
  pack_size   text not null,              -- e.g. '1 kg', '500 g', '50 kg bag'
  unit        text not null default 'pcs',-- how it is counted: pcs / bag / kg
  hsn_code    text,                       -- for GST bills (CMA to fill)
  gst_rate    numeric(5,2),               -- e.g. 5.00 ; empty if not used
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (name, pack_size)
);

-- Customers. Walk-ins all use the single 'Cash customer' (Retail).
create table public.customers (
  id              bigint generated always as identity primary key,
  name            text not null,
  phone           text,
  customer_type   text not null references public.customer_types(code),
  gstin           text,
  credit_allowed  boolean not null default false,  -- can they take udhaar?
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

insert into public.customers (name, customer_type, credit_allowed)
values ('Cash customer', 'RETAIL', false);

-- Rate list: one row every time a rate is set. Old rows are kept,
-- so you always know what the rate was on any past date.
create table public.prices (
  id              bigint generated always as identity primary key,
  product_id      bigint not null references public.products(id),
  customer_type   text not null references public.customer_types(code),
  rate            numeric(12,2) not null check (rate > 0),
  effective_from  timestamptz not null default now(),
  set_by          uuid references auth.users(id),
  created_at      timestamptz not null default now()
);
create index prices_lookup_idx
  on public.prices (product_id, customer_type, effective_from desc);

-- Bill number counter, one row per financial year
create table public.bill_counters (
  fy        text primary key,
  last_seq  int not null default 0
);

-- Bills (the new pink parchi, but permanent)
create table public.bills (
  id             bigint generated always as identity primary key,
  bill_no        text not null unique,          -- e.g. JFM/26-27/000124
  fy             text not null,
  seq            int not null,
  bill_time      timestamptz not null default now(),
  bill_date      date not null default public.today_ist(),
  customer_id    bigint not null references public.customers(id),
  customer_type  text not null references public.customer_types(code),
  payment_mode   text not null check (payment_mode in ('CASH', 'UPI', 'UDHAAR')),
  total          numeric(14,2) not null,
  status         text not null default 'ACTIVE' check (status in ('ACTIVE', 'CANCELLED')),
  cancel_reason  text,
  cancelled_by   uuid references auth.users(id),
  cancelled_at   timestamptz,
  created_by     uuid not null references auth.users(id),
  device         text,
  unique (fy, seq)
);
create index bills_date_idx on public.bills (bill_date);

-- Lines on each bill. The rate is copied in at the moment of sale,
-- so later rate changes never alter old bills.
create table public.bill_items (
  id          bigint generated always as identity primary key,
  bill_id     bigint not null references public.bills(id),
  product_id  bigint not null references public.products(id),
  qty         numeric(12,3) not null check (qty > 0),
  rate        numeric(12,2) not null,
  amount      numeric(14,2) generated always as (round(qty * rate, 2)) stored
);
create index bill_items_bill_idx on public.bill_items (bill_id);

-- Every stock movement: + coming in, - going out
create table public.stock_moves (
  id          bigint generated always as identity primary key,
  product_id  bigint not null references public.products(id),
  qty         numeric(12,3) not null check (qty <> 0),
  reason      text not null check (reason in ('OPENING', 'STOCK_IN', 'SALE', 'CANCEL', 'ADJUSTMENT')),
  bill_id     bigint references public.bills(id),
  note        text,
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now()
);
create index stock_moves_product_idx on public.stock_moves (product_id);

-- Day-end: expected cash (from bills) vs counted cash (from the galla)
create table public.day_closings (
  id             bigint generated always as identity primary key,
  close_date     date not null unique,
  bills_count    int not null,
  expected_cash  numeric(14,2) not null,
  counted_cash   numeric(14,2) not null,
  difference     numeric(14,2) generated always as (counted_cash - expected_cash) stored,
  upi_total      numeric(14,2) not null,
  udhaar_total   numeric(14,2) not null,
  note           text,
  closed_by      uuid not null references auth.users(id),
  closed_at      timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 2. READY-MADE VIEWS (calculated tables the dashboard reads)
-- ---------------------------------------------------------------------

-- The rate in force right now for each product x customer type
create view public.current_prices with (security_invoker = true) as
select distinct on (product_id, customer_type)
       product_id, customer_type, rate, effective_from
from public.prices
where effective_from <= now()
order by product_id, customer_type, effective_from desc;

-- Stock in hand = sum of all movements
create view public.stock_on_hand with (security_invoker = true) as
select p.id as product_id, p.name, p.pack_size, p.unit,
       coalesce(sum(m.qty), 0) as qty
from public.products p
left join public.stock_moves m on m.product_id = p.id
group by p.id, p.name, p.pack_size, p.unit;

-- Sales per day, split by customer type and payment mode
create view public.daily_sales_by_type with (security_invoker = true) as
select bill_date, customer_type, payment_mode,
       count(*) as bills, sum(total) as amount
from public.bills
where status = 'ACTIVE'
group by bill_date, customer_type, payment_mode;

-- Sales per day per product
create view public.daily_sales_by_product with (security_invoker = true) as
select b.bill_date, bi.product_id, p.name, p.pack_size, b.customer_type,
       sum(bi.qty) as qty, sum(bi.amount) as amount
from public.bill_items bi
join public.bills b    on b.id = bi.bill_id
join public.products p on p.id = bi.product_id
where b.status = 'ACTIVE'
group by b.bill_date, bi.product_id, p.name, p.pack_size, b.customer_type;


-- ---------------------------------------------------------------------
-- 3. WHO IS LOGGED IN? (used by every rule below)
-- ---------------------------------------------------------------------

-- Returns 'staff' / 'cma' / 'owner' for the logged-in person,
-- or nothing if they are not an active staff member.
create or replace function public.my_role()
returns text
language sql stable security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and active
$$;


-- ---------------------------------------------------------------------
-- 4. HARD LOCKS: nothing can be deleted, bills can't be edited
--    (these apply to everyone, even through the Supabase screen)
-- ---------------------------------------------------------------------

create or replace function public.block_delete()
returns trigger language plpgsql
set search_path = public
as $$
begin
  raise exception 'Deleting from % is not allowed. Cancel the bill instead.', tg_table_name;
end $$;

create or replace function public.block_update()
returns trigger language plpgsql
set search_path = public
as $$
begin
  raise exception 'Records in % cannot be edited.', tg_table_name;
end $$;

-- A bill may only change in one way: ACTIVE -> CANCELLED
create or replace function public.guard_bill_update()
returns trigger language plpgsql
set search_path = public
as $$
begin
  if old.status = 'ACTIVE' and new.status = 'CANCELLED'
     and new.bill_no = old.bill_no
     and new.total = old.total
     and new.customer_id = old.customer_id
     and new.payment_mode = old.payment_mode
     and new.bill_time = old.bill_time
     and new.bill_date = old.bill_date then
    return new;
  end if;
  raise exception 'Bills cannot be edited. Cancel it and make a new bill.';
end $$;

create trigger bills_no_delete       before delete on public.bills       for each row execute function public.block_delete();
create trigger bill_items_no_delete  before delete on public.bill_items  for each row execute function public.block_delete();
create trigger stock_moves_no_delete before delete on public.stock_moves for each row execute function public.block_delete();
create trigger prices_no_delete      before delete on public.prices      for each row execute function public.block_delete();

create trigger bills_guard_update       before update on public.bills       for each row execute function public.guard_bill_update();
create trigger bill_items_no_update     before update on public.bill_items  for each row execute function public.block_update();
create trigger stock_moves_no_update    before update on public.stock_moves for each row execute function public.block_update();
create trigger prices_no_update         before update on public.prices      for each row execute function public.block_update();


-- ---------------------------------------------------------------------
-- 5. THE APP'S BUTTONS (functions)
-- ---------------------------------------------------------------------

-- MAKE A BILL
-- The app sends: customer id, payment mode, and items like
--   [{"product_id": 1, "qty": 2}, {"product_id": 3, "qty": 1}]
-- The database: checks everything, looks up rates itself, gives the
-- next bill number, saves the bill, and reduces stock. All or nothing.
create or replace function public.create_bill(
  p_customer_id   bigint,
  p_payment_mode  text,
  p_items         jsonb,
  p_device        text default null
)
returns public.bills
language plpgsql security definer
set search_path = public
as $$
declare
  v_role   text := public.my_role();
  v_cust   public.customers;
  v_fy     text := public.fy_label(now());
  v_seq    int;
  v_bill   public.bills;
  v_item   jsonb;
  v_pid    bigint;
  v_qty    numeric;
  v_rate   numeric;
  v_pids   bigint[]  := '{}';
  v_qtys   numeric[] := '{}';
  v_rates  numeric[] := '{}';
  v_total  numeric   := 0;
  i        int;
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

  select * into v_cust from customers where id = p_customer_id and active;
  if not found then
    raise exception 'Customer not found or inactive';
  end if;

  if p_payment_mode = 'UDHAAR' and not v_cust.credit_allowed then
    raise exception 'Udhaar is not allowed for %', v_cust.name;
  end if;

  -- Pass 1: check every line and look up the correct rate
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
    from current_prices cp
    join products p on p.id = cp.product_id
    where cp.product_id = v_pid
      and cp.customer_type = v_cust.customer_type
      and p.active;

    if v_rate is null then
      raise exception 'No rate set for product % for customer type %', v_pid, v_cust.customer_type;
    end if;

    v_pids  := v_pids  || v_pid;
    v_qtys  := v_qtys  || v_qty;
    v_rates := v_rates || v_rate;
    v_total := v_total + round(v_qty * v_rate, 2);
  end loop;

  -- Pass 2: next bill number (locks the counter, so two machines
  -- billing at the same second still get different numbers)
  insert into bill_counters (fy, last_seq) values (v_fy, 1)
  on conflict (fy) do update set last_seq = bill_counters.last_seq + 1
  returning last_seq into v_seq;

  insert into bills (bill_no, fy, seq, customer_id, customer_type,
                     payment_mode, total, created_by, device)
  values ('JFM/' || v_fy || '/' || lpad(v_seq::text, 6, '0'), v_fy, v_seq,
          v_cust.id, v_cust.customer_type, p_payment_mode, v_total,
          auth.uid(), p_device)
  returning * into v_bill;

  for i in 1 .. array_length(v_pids, 1) loop
    insert into bill_items (bill_id, product_id, qty, rate)
    values (v_bill.id, v_pids[i], v_qtys[i], v_rates[i]);

    insert into stock_moves (product_id, qty, reason, bill_id, created_by)
    values (v_pids[i], -v_qtys[i], 'SALE', v_bill.id, auth.uid());
  end loop;

  return v_bill;
end $$;


-- CANCEL A BILL (CMA or owner only, reason required)
-- Stock goes back in. The bill stays in the records, marked CANCELLED.
create or replace function public.cancel_bill(p_bill_id bigint, p_reason text)
returns public.bills
language plpgsql security definer
set search_path = public
as $$
declare
  v_role text := public.my_role();
  v_bill public.bills;
begin
  if v_role is null or v_role not in ('cma', 'owner') then
    raise exception 'Only the CMA or owner can cancel a bill';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required to cancel a bill';
  end if;

  select * into v_bill from bills where id = p_bill_id for update;
  if not found then
    raise exception 'Bill not found';
  end if;
  if v_bill.status = 'CANCELLED' then
    raise exception 'Bill % is already cancelled', v_bill.bill_no;
  end if;
  if exists (select 1 from day_closings where close_date = v_bill.bill_date) then
    raise exception 'The day % is already closed. Ask the owner to reopen it first.', v_bill.bill_date;
  end if;

  insert into stock_moves (product_id, qty, reason, bill_id, created_by, note)
  select product_id, qty, 'CANCEL', p_bill_id, auth.uid(), 'Cancelled: ' || p_reason
  from bill_items where bill_id = p_bill_id;

  update bills
     set status = 'CANCELLED', cancel_reason = p_reason,
         cancelled_by = auth.uid(), cancelled_at = now()
   where id = p_bill_id
  returning * into v_bill;

  return v_bill;
end $$;


-- STOCK IN (any staff): a load arrives from Tatisilwai
create or replace function public.stock_in(p_product_id bigint, p_qty numeric, p_note text default null)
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
  if not exists (select 1 from products where id = p_product_id and active) then
    raise exception 'Product not found or inactive';
  end if;

  insert into stock_moves (product_id, qty, reason, note, created_by)
  values (p_product_id, p_qty, 'STOCK_IN', p_note, auth.uid())
  returning * into v_move;
  return v_move;
end $$;


-- STOCK CORRECTION (CMA or owner): opening stock or a physical-count fix.
-- Use a + number to add, a - number to reduce. A note is required.
create or replace function public.adjust_stock(p_product_id bigint, p_qty numeric, p_note text, p_is_opening boolean default false)
returns public.stock_moves
language plpgsql security definer
set search_path = public
as $$
declare
  v_role text := public.my_role();
  v_move public.stock_moves;
begin
  if v_role is null or v_role not in ('cma', 'owner') then
    raise exception 'Only the CMA or owner can correct stock';
  end if;
  if p_qty is null or p_qty = 0 then
    raise exception 'Quantity cannot be 0';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'A note is required for a stock correction';
  end if;
  if not exists (select 1 from products where id = p_product_id) then
    raise exception 'Product not found';
  end if;

  insert into stock_moves (product_id, qty, reason, note, created_by)
  values (p_product_id, p_qty,
          case when p_is_opening then 'OPENING' else 'ADJUSTMENT' end,
          p_note, auth.uid())
  returning * into v_move;
  return v_move;
end $$;


-- CHANGE A RATE (CMA or owner). Takes effect for the very next bill.
create or replace function public.set_rate(p_product_id bigint, p_customer_type text, p_rate numeric)
returns public.prices
language plpgsql security definer
set search_path = public
as $$
declare
  v_role  text := public.my_role();
  v_price public.prices;
begin
  if v_role is null or v_role not in ('cma', 'owner') then
    raise exception 'Only the CMA or owner can change rates';
  end if;
  if p_rate is null or p_rate <= 0 then
    raise exception 'Rate must be more than 0';
  end if;
  if not exists (select 1 from products where id = p_product_id) then
    raise exception 'Product not found';
  end if;
  if not exists (select 1 from customer_types where code = p_customer_type) then
    raise exception 'Unknown customer type %', p_customer_type;
  end if;

  insert into prices (product_id, customer_type, rate, set_by)
  values (p_product_id, p_customer_type, p_rate, auth.uid())
  returning * into v_price;
  return v_price;
end $$;


-- CLOSE THE DAY (any staff): enter the cash counted in the galla.
-- The database works out what the cash SHOULD be and saves the difference.
create or replace function public.close_day(p_counted_cash numeric, p_note text default null)
returns public.day_closings
language plpgsql security definer
set search_path = public
as $$
declare
  v_day     date := public.today_ist();
  v_closing public.day_closings;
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

  insert into day_closings (close_date, bills_count, expected_cash, counted_cash,
                            upi_total, udhaar_total, note, closed_by)
  select v_day,
         count(*),
         coalesce(sum(total) filter (where payment_mode = 'CASH'),   0),
         p_counted_cash,
         coalesce(sum(total) filter (where payment_mode = 'UPI'),    0),
         coalesce(sum(total) filter (where payment_mode = 'UDHAAR'), 0),
         p_note,
         auth.uid()
  from bills
  where bill_date = v_day and status = 'ACTIVE'
  returning * into v_closing;

  return v_closing;
end $$;


-- REOPEN A DAY (owner only), e.g. to cancel a wrong bill after closing
create or replace function public.reopen_day(p_date date)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'Only the owner can reopen a closed day';
  end if;
  delete from day_closings where close_date = p_date;
  if not found then
    raise exception 'That day was not closed';
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 6. PERMISSIONS (Row Level Security)
--    Default = nobody can do anything. Then we open specific doors.
-- ---------------------------------------------------------------------

alter table public.profiles       enable row level security;
alter table public.customer_types enable row level security;
alter table public.products       enable row level security;
alter table public.customers      enable row level security;
alter table public.prices         enable row level security;
alter table public.bill_counters  enable row level security;
alter table public.bills          enable row level security;
alter table public.bill_items     enable row level security;
alter table public.stock_moves    enable row level security;
alter table public.day_closings   enable row level security;

-- Anyone logged in as active staff can READ the working registers
create policy "staff can read customer types" on public.customer_types for select to authenticated using (public.my_role() is not null);
create policy "staff can read products"       on public.products       for select to authenticated using (public.my_role() is not null);
create policy "staff can read customers"      on public.customers      for select to authenticated using (public.my_role() is not null);
create policy "staff can read prices"         on public.prices         for select to authenticated using (public.my_role() is not null);
create policy "staff can read bills"          on public.bills          for select to authenticated using (public.my_role() is not null);
create policy "staff can read bill items"     on public.bill_items     for select to authenticated using (public.my_role() is not null);
create policy "staff can read stock moves"    on public.stock_moves    for select to authenticated using (public.my_role() is not null);
create policy "staff can read day closings"   on public.day_closings   for select to authenticated using (public.my_role() is not null);

-- Profiles: you see yourself; CMA and owner see everyone
create policy "see own or all if cma/owner" on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() in ('cma', 'owner'));

-- Only CMA / owner can add or edit products and customers
create policy "cma/owner add products"   on public.products  for insert to authenticated with check (public.my_role() in ('cma', 'owner'));
create policy "cma/owner edit products"  on public.products  for update to authenticated using (public.my_role() in ('cma', 'owner')) with check (public.my_role() in ('cma', 'owner'));
create policy "cma/owner add customers"  on public.customers for insert to authenticated with check (public.my_role() in ('cma', 'owner'));
create policy "cma/owner edit customers" on public.customers for update to authenticated using (public.my_role() in ('cma', 'owner')) with check (public.my_role() in ('cma', 'owner'));

-- Bills, items, stock, rates, day closings have NO insert/update/delete
-- doors at all. The only way in is through the functions above, which
-- check the role and the rules themselves.

-- Logged-out visitors get nothing
revoke all on all tables in schema public from anon;

-- Only logged-in users may press the buttons
revoke execute on function public.my_role()                                     from public, anon;
grant execute on function public.my_role()                                      to authenticated;
revoke execute on function public.create_bill(bigint, text, jsonb, text)       from public, anon;
revoke execute on function public.cancel_bill(bigint, text)                     from public, anon;
revoke execute on function public.stock_in(bigint, numeric, text)               from public, anon;
revoke execute on function public.adjust_stock(bigint, numeric, text, boolean)  from public, anon;
revoke execute on function public.set_rate(bigint, text, numeric)               from public, anon;
revoke execute on function public.close_day(numeric, text)                      from public, anon;
revoke execute on function public.reopen_day(date)                              from public, anon;

grant execute on function public.create_bill(bigint, text, jsonb, text)       to authenticated;
grant execute on function public.cancel_bill(bigint, text)                     to authenticated;
grant execute on function public.stock_in(bigint, numeric, text)               to authenticated;
grant execute on function public.adjust_stock(bigint, numeric, text, boolean)  to authenticated;
grant execute on function public.set_rate(bigint, text, numeric)               to authenticated;
grant execute on function public.close_day(numeric, text)                      to authenticated;
grant execute on function public.reopen_day(date)                              to authenticated;

-- Done. Next: run 02_dummy_data.sql to try it with sample products.
