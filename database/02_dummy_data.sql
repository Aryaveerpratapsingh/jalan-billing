-- =====================================================================
--  JFM BILLING - DUMMY DATA FOR TESTING ONLY
--
--  Products, rates and customers below are MADE UP so we can test.
--  They will be replaced with JFM's real list from your Excel sheet.
--
--  HOW TO USE: Supabase > SQL Editor > New query > paste > Run
--  (after 01_schema.sql).
-- =====================================================================

-- 6 sample products
insert into public.products (name, pack_size, unit) values
  ('Besan',        '1 kg',  'pcs'),
  ('Besan',        '500 g', 'pcs'),
  ('Sattu',        '1 kg',  'pcs'),
  ('Sattu',        '500 g', 'pcs'),
  ('Chakki Atta',  '5 kg',  'pcs'),
  ('Chakki Atta',  '10 kg', 'pcs');

-- Sample rates: each product gets 4 rates, one per customer type.
-- Distributor lowest, Retail highest (made-up numbers).
insert into public.prices (product_id, customer_type, rate)
select p.id, t.code,
       round(base.rate * t.factor, 2)
from public.products p
join (values
  ('Besan', '1 kg', 110.00), ('Besan', '500 g', 58.00),
  ('Sattu', '1 kg', 120.00), ('Sattu', '500 g', 62.00),
  ('Chakki Atta', '5 kg', 230.00), ('Chakki Atta', '10 kg', 450.00)
) as base(name, pack_size, rate)
  on base.name = p.name and base.pack_size = p.pack_size
cross join (values
  ('DISTRIBUTOR', 0.88), ('UPPER_BAZAR', 0.92),
  ('PANDRA',      0.95), ('RETAIL',      1.00)
) as t(code, factor);

-- Sample customers (the 'Cash customer' already exists)
insert into public.customers (name, phone, customer_type, credit_allowed) values
  ('Sharma Traders (DUMMY)', '9000000001', 'DISTRIBUTOR', true),
  ('Gupta Stores (DUMMY)',   '9000000002', 'UPPER_BAZAR', true),
  ('Pandra Shop (JFM)',      null,         'PANDRA',      true);

-- Opening stock: 100 of each product
insert into public.stock_moves (product_id, qty, reason, note)
select id, 100, 'OPENING', 'Dummy opening stock' from public.products;
