-- =====================================================================
-- v5: usernames, accounts, roles & permissions
-- In plain English:
--  * Every login now has a USERNAME (plus the email behind it, used only
--    for "forgot password").
--  * People can create their own account, but it stays "waiting for
--    approval" and can do nothing until the owner gives it a role.
--  * Roles are a list of ticked permissions (New bill, Returns, Rates...).
--    The owner can make new roles and change what each role may do.
--  * The database itself checks the permission on every action, so
--    hiding a button is not the only protection.
-- =====================================================================

-- 1. ROLES ------------------------------------------------------------
create table public.roles (
  code         text primary key check (code ~ '^[a-z0-9_]{2,30}$'),
  name         text not null,
  name_hi      text not null default '',
  permissions  text[] not null default '{}',
  is_system    boolean not null default false,   -- owner role: cannot be edited
  active       boolean not null default true,
  sort_order   int not null default 100,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Every permission the app knows about (used to check what is saved)
create or replace function public.all_permissions()
returns text[] language sql immutable as $$
  select array['bill_new','bills_view','stock_in','damage','credit','salesman','close_day',
               'discount_over','credit_over','cancel_bill','returns','cancel_payment','reopen_day',
               'stock_adjust','rates','customers','schemes','salesmen_manage','settings','alerts',
               'backup','users']
$$;

insert into public.roles (code, name, name_hi, permissions, is_system, sort_order) values
  ('owner', 'Owner', 'मालिक', public.all_permissions(), true, 1),
  ('cma',   'CMA',   'सीएमए',
     array['bill_new','bills_view','stock_in','damage','credit','salesman','close_day',
           'discount_over','credit_over','cancel_bill','returns','cancel_payment',
           'stock_adjust','rates','customers','schemes','salesmen_manage','alerts','backup'], false, 2),
  ('staff', 'Counter staff', 'काउंटर स्टाफ',
     array['bill_new','bills_view','stock_in','damage','credit','salesman','close_day'], false, 3);

-- 2. PROFILES: username, email, phone, waiting-for-approval ------------
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles alter column role drop not null;
alter table public.profiles add constraint profiles_role_fkey foreign key (role) references public.roles(code);
alter table public.profiles
  add column username    text,
  add column email       text,
  add column phone       text,
  add column pending     boolean not null default false,
  add column approved_by uuid references auth.users(id),
  add column approved_at timestamptz,
  add column updated_at  timestamptz not null default now();

do $$
begin
update public.profiles p set email = u.email from auth.users u where u.id = p.id;
-- Starting usernames for logins that already exist (can be changed later)
update public.profiles set username = case role when 'owner' then 'titu' when 'cma' then 'cma' else 'counter' end
 where username is null;
update public.profiles p set username = p.username || '_' || substr(p.id::text, 1, 4)
 where exists (select 1 from public.profiles q where q.username = p.username and q.id < p.id);
end $$;

alter table public.profiles alter column username set not null;
alter table public.profiles add constraint profiles_username_format check (username ~ '^[a-z0-9._]{3,20}$');
create unique index profiles_username_key on public.profiles (lower(username));
alter table public.profiles add constraint profiles_active_needs_role check (not active or role is not null);
alter table public.profiles add constraint profiles_pending_not_active check (not (pending and active));

-- Log of every account change (who approved whom, role changes, password resets)
create table public.account_changes (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  by_user    uuid,
  by_name    text,
  target     uuid not null,
  action     text not null,
  detail     text
);
create trigger account_changes_no_update before update on public.account_changes for each row execute function public.block_update();
create trigger account_changes_no_delete before delete on public.account_changes for each row execute function public.block_delete();
create trigger roles_no_delete before delete on public.roles for each row execute function public.block_delete();

-- Setting: shop code needed to create an account (stops strangers)
insert into public.settings (key, text_value)
values ('signup_code', lpad((floor(random() * 1000000))::int::text, 6, '0'))
on conflict (key) do nothing;

-- 3. WHO CAN DO WHAT --------------------------------------------------
create or replace function public.has_perm(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles pr join public.roles r on r.code = pr.role
     where pr.id = auth.uid() and pr.active and r.active
       and (r.code = 'owner' or p_key = any (r.permissions)))
$$;

create or replace function public.deny(p_key text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is null then
    raise exception 'Not allowed: please log in with an active staff account';
  end if;
  raise exception 'Not allowed for your role: %', p_key;
end $$;

-- What the app needs to know about the logged-in person
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', pr.id, 'username', pr.username, 'full_name', pr.full_name, 'email', pr.email,
    'role', pr.role, 'role_name', r.name, 'role_name_hi', r.name_hi,
    'active', pr.active and coalesce(r.active, false), 'pending', pr.pending,
    'permissions', case when pr.role = 'owner' then to_jsonb(public.all_permissions())
                        when pr.active and r.active then to_jsonb(r.permissions)
                        else '[]'::jsonb end)
    from public.profiles pr left join public.roles r on r.code = pr.role
   where pr.id = auth.uid()
$$;

-- 4. ACCOUNT BUTTONS (owner / anyone with the Users permission) ---------
create or replace function public.log_account(p_target uuid, p_action text, p_detail text)
returns void language sql security definer set search_path = public as $$
  insert into public.account_changes (by_user, by_name, target, action, detail)
  values (auth.uid(), (select full_name from public.profiles where id = auth.uid()), p_target, p_action, p_detail)
$$;
revoke execute on function public.log_account(uuid, text, text) from public, anon, authenticated;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'owner')
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

create or replace function public.list_users()
returns table (id uuid, username text, full_name text, email text, phone text, role text,
               role_name text, role_name_hi text, active boolean, pending boolean,
               created_at timestamptz, approved_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('users') then perform public.deny('users'); end if;
  return query
    select p.id, p.username, p.full_name, p.email, p.phone, p.role, r.name, r.name_hi,
           p.active, p.pending, p.created_at, p.approved_at, u.last_sign_in_at
      from public.profiles p
      left join public.roles r on r.code = p.role
      left join auth.users u on u.id = p.id
     order by p.pending desc, p.active desc, p.full_name;
end $$;

-- checks shared by the buttons below
create or replace function public.check_can_touch(p_user uuid)
returns public.profiles language plpgsql stable security definer set search_path = public as $$
declare v public.profiles;
begin
  if not public.has_perm('users') then perform public.deny('users'); end if;
  select * into v from public.profiles where id = p_user;
  if not found then raise exception 'Account not found'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own account here'; end if;
  if v.role = 'owner' and not public.is_owner() then
    raise exception 'Only the owner can change an owner account';
  end if;
  return v;
end $$;
revoke execute on function public.check_can_touch(uuid) from public, anon, authenticated;

create or replace function public.approve_user(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  v := public.check_can_touch(p_user);
  if not v.pending then raise exception 'This account is not waiting for approval'; end if;
  if not exists (select 1 from public.roles where code = p_role and active) then raise exception 'Unknown role %', p_role; end if;
  if p_role = 'owner' and not public.is_owner() then raise exception 'Only the owner can make someone an owner'; end if;
  update public.profiles set pending = false, active = true, role = p_role,
         approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = p_user;
  perform public.log_account(p_user, 'APPROVED', p_role);
end $$;

create or replace function public.set_user_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  v := public.check_can_touch(p_user);
  if v.pending then raise exception 'Approve the account first'; end if;
  if not exists (select 1 from public.roles where code = p_role and active) then raise exception 'Unknown role %', p_role; end if;
  if p_role = 'owner' and not public.is_owner() then raise exception 'Only the owner can make someone an owner'; end if;
  if v.role = 'owner' and p_role <> 'owner'
     and (select count(*) from public.profiles where role = 'owner' and active and id <> p_user) = 0 then
    raise exception 'There must always be at least one owner';
  end if;
  update public.profiles set role = p_role, updated_at = now() where id = p_user;
  perform public.log_account(p_user, 'ROLE', coalesce(v.role, '-') || ' -> ' || p_role);
end $$;

-- Turn an account on / off. Turning off a waiting account = rejecting it.
create or replace function public.set_user_active(p_user uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  v := public.check_can_touch(p_user);
  if p_active then
    if v.pending then raise exception 'Approve the account first'; end if;
    if v.role is null then raise exception 'Give the account a role first'; end if;
    update public.profiles set active = true, updated_at = now() where id = p_user;
    perform public.log_account(p_user, 'ENABLED', null);
  else
    if v.role = 'owner' and (select count(*) from public.profiles where role = 'owner' and active and id <> p_user) = 0 then
      raise exception 'There must always be at least one owner';
    end if;
    update public.profiles set active = false, pending = false, updated_at = now() where id = p_user;
    perform public.log_account(p_user, case when v.pending then 'REJECTED' else 'DISABLED' end, null);
  end if;
end $$;

create or replace function public.update_user(p_user uuid, p_full_name text, p_username text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.profiles;
  v_un text := lower(trim(coalesce(p_username, '')));
begin
  v := public.check_can_touch(p_user);
  if trim(coalesce(p_full_name, '')) = '' then raise exception 'Name is required'; end if;
  if v_un !~ '^[a-z0-9._]{3,20}$' then raise exception 'Username: 3-20 letters, numbers, dot or underscore'; end if;
  if exists (select 1 from public.profiles where lower(username) = v_un and id <> p_user) then
    raise exception 'Username already taken';
  end if;
  update public.profiles set full_name = trim(p_full_name), username = v_un,
         phone = nullif(trim(coalesce(p_phone, '')), ''), updated_at = now()
   where id = p_user;
  perform public.log_account(p_user, 'DETAILS',
    case when v.username <> v_un then 'username ' || v.username || ' -> ' || v_un else 'name/phone' end);
end $$;

create or replace function public.update_my_details(p_full_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not allowed: please log in'; end if;
  if trim(coalesce(p_full_name, '')) = '' then raise exception 'Name is required'; end if;
  update public.profiles set full_name = trim(p_full_name),
         phone = nullif(trim(coalesce(p_phone, '')), ''), updated_at = now()
   where id = auth.uid();
end $$;

-- Create or change a role. Only the owner. The Owner role itself is locked.
create or replace function public.save_role(p_code text, p_name text, p_name_hi text, p_permissions text[], p_active boolean)
returns public.roles language plpgsql security definer set search_path = public as $$
declare
  v_code text := lower(trim(coalesce(p_code, '')));
  v_bad  text[];
  v      public.roles;
begin
  if not public.is_owner() then raise exception 'Only the owner can change roles'; end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Role name is required'; end if;
  if v_code = '' then
    v_code := trim(both '_' from regexp_replace(lower(p_name), '[^a-z0-9]+', '_', 'g'));
    if length(v_code) < 2 then v_code := 'role_' || substr(md5(random()::text), 1, 6); end if;
    while exists (select 1 from public.roles where code = v_code) loop
      v_code := left(v_code, 24) || '_' || substr(md5(random()::text), 1, 4);
    end loop;
  end if;
  if v_code = 'owner' then raise exception 'The Owner role cannot be changed'; end if;
  select array_agg(x) into v_bad from unnest(coalesce(p_permissions, '{}')) x where x <> all (public.all_permissions());
  if v_bad is not null then raise exception 'Unknown permission: %', array_to_string(v_bad, ', '); end if;
  if not coalesce(p_active, true)
     and exists (select 1 from public.profiles where role = v_code and (active or pending)) then
    raise exception 'Move everyone off this role before removing it';
  end if;
  insert into public.roles as r (code, name, name_hi, permissions, active)
  values (v_code, trim(p_name), trim(coalesce(p_name_hi, '')),
          (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_permissions, '{}')) x),
          coalesce(p_active, true))
  on conflict (code) do update
     set name = excluded.name, name_hi = excluded.name_hi, permissions = excluded.permissions,
         active = excluded.active, updated_at = now()
  returning * into v;
  return v;
end $$;
revoke execute on function public.save_role(text, text, text, text[], boolean) from public, anon;

-- 4b. Switch every existing role check to a permission check (done inside the database)
do $do$
declare
  m jsonb := '{"add_customer_type":"customers","adjust_stock":"stock_adjust","cancel_bill":"cancel_bill",
               "cancel_payment":"cancel_payment","close_day":"close_day","record_damage":"damage",
               "record_payment":"credit","reopen_day":"reopen_day","return_items":"returns","set_rate":"rates",
               "stock_in":"stock_in","trip_load":"salesman","trip_settle":"salesman","create_bill_v3":"bill_new"}';
  k text; f record; d text; d2 text; n int;
begin
  for k in select jsonb_object_keys(m) loop
    n := 0;
    for f in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where s.nspname = 'public' and p.proname = k loop
      d := pg_get_functiondef(f.oid);
      d2 := regexp_replace(d,
        E'if (v_role is null|v_role is null or v_role not in \\(''cma'', ''owner''\\)|public\\.my_role\\(\\) is null|public\\.my_role\\(\\) is null or public\\.my_role\\(\\) not in \\(''cma'', ''owner''\\)|public\\.my_role\\(\\) is distinct from ''owner'') then\\n(\\s*)raise exception ''[^'']*'';',
        'if not public.has_perm(''' || (m->>k) || ''') then' || E'\n' || '\2perform public.deny(''' || (m->>k) || ''');');
      if k = 'create_bill_v3' then
        d2 := replace(d2, '(v_type = ''RETAIL'' or v_role in (''cma'', ''owner''))', '(v_type = ''RETAIL'' or public.has_perm(''customers''))');
        d2 := replace(d2, E'  if v_role = ''staff'' then\n    select num_value into v_max_pct', E'  if not public.has_perm(''discount_over'') then\n    select num_value into v_max_pct');
        d2 := replace(d2, 'v_cust.credit_limit is not null and v_role = ''staff'' then', 'v_cust.credit_limit is not null and not public.has_perm(''credit_over'') then');
      end if;
      if d2 = d or position('''cma''' in d2) > 0 or position('''owner''' in d2) > 0 or position('''staff''' in d2) > 0 then
        raise exception 'Could not switch % to permissions', k;
      end if;
      execute d2;
      n := n + 1;
    end loop;
    if n <> 1 then raise exception 'Expected one function %, found %', k, n; end if;
  end loop;
end $do$;

-- 5. RULES ON TABLES (who may change what) ----------------------------
alter table public.roles enable row level security;
alter table public.account_changes enable row level security;
create policy "logged in can read roles"  on public.roles for select to authenticated using (auth.uid() is not null);
create policy "users perm reads changes"  on public.account_changes for select to authenticated using (public.has_perm('users'));

drop policy "see own or all if cma/owner" on public.profiles;
create policy "see own or all if users perm" on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_perm('users'));

drop policy "cma/owner add products"  on public.products;
drop policy "cma/owner edit products" on public.products;
create policy "rates perm adds products"  on public.products for insert to authenticated with check (public.has_perm('rates'));
create policy "rates perm edits products" on public.products for update to authenticated using (public.has_perm('rates')) with check (public.has_perm('rates'));

drop policy "cma/owner add customers"  on public.customers;
drop policy "cma/owner edit customers" on public.customers;
create policy "customers perm adds"  on public.customers for insert to authenticated with check (public.has_perm('customers'));
create policy "customers perm edits" on public.customers for update to authenticated using (public.has_perm('customers')) with check (public.has_perm('customers'));
-- Counter staff with the Credit permission may not change the credit limit: handled by the app; the
-- database keeps customers editable only for the Customers permission.

drop policy "cma/owner edit customer types" on public.customer_types;
create policy "customers perm edits types" on public.customer_types for update to authenticated
  using (public.has_perm('customers')) with check (public.has_perm('customers'));

drop policy "boss add schemes"  on public.schemes;
drop policy "boss edit schemes" on public.schemes;
create policy "schemes perm adds"  on public.schemes for insert to authenticated with check (public.has_perm('schemes'));
create policy "schemes perm edits" on public.schemes for update to authenticated using (public.has_perm('schemes')) with check (public.has_perm('schemes'));

drop policy "boss add salesmen"  on public.salesmen;
drop policy "boss edit salesmen" on public.salesmen;
create policy "salesmen perm adds"  on public.salesmen for insert to authenticated with check (public.has_perm('salesmen_manage'));
create policy "salesmen perm edits" on public.salesmen for update to authenticated using (public.has_perm('salesmen_manage')) with check (public.has_perm('salesmen_manage'));

drop policy "see own or all problems" on public.problem_reports;
drop policy "boss marks problems"     on public.problem_reports;
create policy "see own or all problems" on public.problem_reports for select to authenticated
  using (created_by = auth.uid() or public.has_perm('alerts'));
create policy "alerts perm marks problems" on public.problem_reports for update to authenticated
  using (public.has_perm('alerts')) with check (public.has_perm('alerts'));

drop policy "owner can change settings" on public.settings;
create policy "settings perm changes settings" on public.settings for update to authenticated
  using (public.has_perm('settings')) with check (public.has_perm('settings'));
-- The sign-up code is only readable by people who may change settings or manage users
drop policy "staff can read settings" on public.settings;
create policy "staff can read settings" on public.settings for select to authenticated
  using (public.my_role() is not null and (key <> 'signup_code' or public.has_perm('settings') or public.has_perm('users')));

-- 6. ALERTS: new accounts waiting for approval -------------------------
do $v$
begin
  execute 'create or replace view public.owner_alerts with (security_invoker = true) as '
       || rtrim(rtrim(pg_get_viewdef('public.owner_alerts'::regclass, true)), ';')
       || $q$
UNION ALL
 SELECT 'NEW_ACCOUNT'::text AS kind, p.created_at AS at, p.full_name AS title, p.username AS detail, NULL::numeric AS amount
   FROM profiles p
  WHERE p.pending$q$;
end $v$;

-- 7. PERMISSIONS ON FUNCTIONS -----------------------------------------
revoke execute on function public.all_permissions() from public, anon;
revoke execute on function public.has_perm(text) from public, anon;
revoke execute on function public.deny(text) from public, anon;
revoke execute on function public.my_access() from public, anon;
revoke execute on function public.list_users() from public, anon;
revoke execute on function public.approve_user(uuid, text) from public, anon;
revoke execute on function public.set_user_role(uuid, text) from public, anon;
revoke execute on function public.set_user_active(uuid, boolean) from public, anon;
revoke execute on function public.update_user(uuid, text, text, text) from public, anon;
revoke execute on function public.save_role(text, text, text, text[], boolean) from public, anon;
revoke execute on function public.update_my_details(text, text) from public, anon;
grant execute on function public.all_permissions() to authenticated;
grant execute on function public.has_perm(text) to authenticated;
grant execute on function public.my_access() to authenticated;
grant execute on function public.list_users() to authenticated;
grant execute on function public.approve_user(uuid, text) to authenticated;
grant execute on function public.set_user_role(uuid, text) to authenticated;
grant execute on function public.set_user_active(uuid, boolean) to authenticated;
grant execute on function public.update_user(uuid, text, text, text) to authenticated;
grant execute on function public.save_role(text, text, text, text[], boolean) to authenticated;
grant execute on function public.update_my_details(text, text) to authenticated;
revoke all on public.roles, public.account_changes from anon;

-- v5b: wrong-password counter (written only by the 'account' server function)
create table public.login_attempts (
  id        bigint generated always as identity primary key,
  login     text not null,
  ok        boolean not null,
  at        timestamptz not null default now()
);
create index login_attempts_login_at on public.login_attempts (lower(login), at desc);
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;

-- v5c: my_access also returns the phone number
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', pr.id, 'username', pr.username, 'full_name', pr.full_name, 'email', pr.email, 'phone', pr.phone,
    'role', pr.role, 'role_name', r.name, 'role_name_hi', r.name_hi,
    'active', pr.active and coalesce(r.active, false), 'pending', pr.pending,
    'permissions', case when pr.role = 'owner' then to_jsonb(public.all_permissions())
                        when pr.active and r.active then to_jsonb(r.permissions)
                        else '[]'::jsonb end)
    from public.profiles pr left join public.roles r on r.code = pr.role
   where pr.id = auth.uid()
$$;
revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;
