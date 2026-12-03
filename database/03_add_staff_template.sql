-- =====================================================================
--  JFM BILLING - GIVE SOMEONE A LOGIN AND A ROLE
--
--  Step 1 (in Supabase, no code):
--    Authentication > Users > Add user > "Create new user"
--    Enter their email + a password, tick "Auto Confirm User", Create.
--    (Counter staff can use simple emails like counter1@jalanmills.com)
--
--  Step 2: edit the email, name and role below, then Run this here in
--  SQL Editor. Role must be one of: 'owner', 'cma', 'staff'
--    owner = sees everything, changes rates, reopens closed days
--    cma   = sees everything, changes rates, cancels bills
--    staff = makes bills, stock-in, closes the day
-- =====================================================================

insert into public.profiles (id, full_name, role)
select id, 'Titu', 'owner'                 -- <-- change name and role
from auth.users
where email = 'your-email@example.com';    -- <-- change to their email

-- To switch someone off (e.g. staff leaves), keep their history but block them:
-- update public.profiles set active = false
-- where id = (select id from auth.users where email = 'their-email@example.com');
