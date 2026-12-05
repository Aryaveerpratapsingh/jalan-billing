-- v12 (5 Dec 2026): phone notifications (web push) for Admins.
-- Alerts: day close summary, cash short, bill cancelled, big discount, low / out of stock,
--         day not closed by 9:30 pm, problem reported, new account waiting, test.
-- Who gets them: active people whose role has the 'alerts' permission (Admin has all),
--                minus any alert they switched off (profiles.prefs.notify.<kind> = false).
-- How: a trigger calls public.notify(...) -> pg_net posts to the Edge Function 'notify'
--      -> it sends Web Push to each saved phone. The shared secret and the VAPID keys live in Vault only.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- phones that switched notifications on
create table if not exists public.push_subscriptions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  device     text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own phones" on public.push_subscriptions;
create policy "own phones" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Bad notification details from this phone';
  end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 120))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device;
end $$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- secrets in Vault (made here, never shown to anyone)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'notify_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'notify_secret', 'Shared secret: database -> notify Edge Function');
  end if;
end $$;

-- for the Edge Function only (service role)
create or replace function public.notify_check_secret(p_secret text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'notify_secret' and decrypted_secret = p_secret);
$$;
create or replace function public.notify_keys()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'public',  (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public'),
    'private', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private'));
$$;
create or replace function public.notify_save_keys(p_public text, p_private text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from vault.secrets where name = 'vapid_public') then return; end if;
  perform vault.create_secret(p_public, 'vapid_public', 'Web Push public key');
  perform vault.create_secret(p_private, 'vapid_private', 'Web Push private key');
end $$;
create or replace function public.push_targets(p_kind text, p_user uuid default null)
returns table (id bigint, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select s.id, s.endpoint, s.p256dh, s.auth
    from push_subscriptions s
    join profiles pr on pr.id = s.user_id
    join roles r on r.code = pr.role
   where pr.active and not coalesce(pr.pending, false) and r.active
     and (case when p_user is not null then s.user_id = p_user
               else (r.code = 'owner' or 'alerts' = any (r.permissions))
                    and coalesce(pr.prefs -> 'notify' ->> p_kind, 'true') <> 'false' end);
$$;
create or replace function public.push_done(p_ok bigint[], p_gone bigint[])
returns void language sql security definer set search_path = public as $$
  update push_subscriptions set last_ok_at = now() where id = any (coalesce(p_ok, '{}'));
  delete from push_subscriptions where id = any (coalesce(p_gone, '{}'));
$$;

-- for the app: the public key phones need to subscribe
create or replace function public.vapid_public_key()
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public';
$$;

-- send one alert (called by triggers; never fails the action that caused it)
create or replace function public.notify(p_kind text, p_title text, p_body text, p_url text default '/', p_user uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'notify_secret';
  if v_secret is null then return; end if;
  perform net.http_post(
    url := 'https://mjqhvmmrynvhrxfponua.supabase.co/functions/v1/notify',
    body := jsonb_build_object('kind', p_kind, 'title', left(p_title, 120), 'body', left(p_body, 300), 'url', coalesce(p_url, '/'), 'user', p_user),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
    timeout_milliseconds := 8000);
exception when others then
  raise warning 'notify failed: %', sqlerrm;
end $$;

-- "Send me a test notification" button
create or replace function public.notify_me_test()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if not exists (select 1 from push_subscriptions where user_id = auth.uid()) then
    raise exception 'Notifications are not switched on for this phone yet';
  end if;
  perform public.notify('test', 'Jalan App ✓', 'Notifications are working on this phone.', '/', auth.uid());
end $$;

-- ===== the alerts =====
create or replace function public.alert_bills() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_pct numeric;
begin
  if tg_op = 'UPDATE' and new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED' then
    perform public.notify('cancel', 'Bill cancelled: ' || new.bill_no,
      '₹' || new.total || ' · ' || coalesce(new.customer_name, 'Cash customer') || ' · by ' ||
      coalesce((select full_name from profiles where id = new.cancelled_by), '?') || coalesce(' · ' || nullif(new.cancel_reason, ''), ''),
      '/?open=bill:' || new.id);
  elsif tg_op = 'INSERT' and coalesce(new.discount, 0) > 0 and coalesce(new.subtotal, 0) > 0 then
    select num_value into v_pct from settings where key = 'big_discount_alert_pct';
    if v_pct is not null and new.discount * 100 / new.subtotal >= v_pct then
      perform public.notify('discount', 'Big discount: ' || round(new.discount * 100 / new.subtotal, 1) || '% on ' || new.bill_no,
        '₹' || new.discount || ' off ₹' || new.subtotal || ' · ' || coalesce(new.customer_name, 'Cash customer') || ' · by ' ||
        coalesce(new.billed_by_name, '?') || coalesce(' · ' || nullif(new.discount_reason, ''), ''),
        '/?open=bill:' || new.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists bills_alert on public.bills;
create trigger bills_alert after insert or update on public.bills for each row execute function public.alert_bills();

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
    ' · Cash ' || case when new.difference = 0 then 'matched ✓' when new.difference > 0 then 'over ₹' || new.difference else 'short ₹' || abs(new.difference) end,
    '/');
  if new.difference < 0 then
    perform public.notify('cash', 'Cash short ₹' || abs(new.difference) || ' at day close',
      'Expected ₹' || new.expected_cash || ', counted ₹' || new.counted_cash || ' · by ' ||
      coalesce((select full_name from profiles where id = new.closed_by), '?'), '/');
  end if;
  return null;
end $$;
drop trigger if exists day_close_alert on public.day_closings;
create trigger day_close_alert after insert on public.day_closings for each row execute function public.alert_day_close();

create or replace function public.alert_low_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_after numeric; v_before numeric; v_lvl numeric; v_name text;
begin
  if new.qty >= 0 then return null; end if;
  select qty into v_after from stock_on_hand where product_id = new.product_id;
  v_before := coalesce(v_after, 0) - new.qty;
  select coalesce(num_value, 10) into v_lvl from settings where key = 'low_stock_level';
  v_lvl := coalesce(v_lvl, 10);
  select name || ' ' || pack_size into v_name from products where id = new.product_id;
  if v_before > 0 and coalesce(v_after, 0) <= 0 then
    perform public.notify('stock', 'Out of stock: ' || v_name, 'Enter new stock so the counter can bill it again.', '/');
  elsif v_before > v_lvl and coalesce(v_after, 0) <= v_lvl then
    perform public.notify('stock', 'Low stock: ' || v_name, 'Only ' || v_after || ' left.', '/');
  end if;
  return null;
end $$;
drop trigger if exists stock_alert on public.stock_moves;
create trigger stock_alert after insert on public.stock_moves for each row execute function public.alert_low_stock();

create or replace function public.alert_problem() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify('problem', 'Problem reported' || coalesce(' by ' || new.reporter_name, ''),
    left(new.message, 200) || coalesce(' · ' || nullif(new.screen, ''), ''), '/');
  return null;
end $$;
drop trigger if exists problem_alert on public.problem_reports;
create trigger problem_alert after insert on public.problem_reports for each row execute function public.alert_problem();

create or replace function public.alert_new_account() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.pending, false) then
    perform public.notify('account', 'New account waiting: ' || coalesce(new.full_name, new.username, ''),
      'Approve or reject it in Manage → Users & roles.', '/');
  end if;
  return null;
end $$;
drop trigger if exists account_alert on public.profiles;
create trigger account_alert after insert on public.profiles for each row execute function public.alert_new_account();

-- 9:30 pm: bills today but the day is not closed
create or replace function public.alert_unclosed_day()
returns void language plpgsql security definer set search_path = public as $$
declare v_day date := public.today_ist(); n int; t numeric;
begin
  if exists (select 1 from day_closings where close_date = v_day) then return; end if;
  select count(*), coalesce(sum(total), 0) into n, t from bills where bill_date = v_day and status = 'ACTIVE';
  if n = 0 then return; end if;
  perform public.notify('unclosed', 'Day not closed yet', n || ' bills · ₹' || t || ' so far. Count the cash and close the day.', '/');
end $$;
do $$
begin
  perform cron.unschedule('jalan-unclosed-day') where exists (select 1 from cron.job where jobname = 'jalan-unclosed-day');
  perform cron.schedule('jalan-unclosed-day', '0 16 * * *', 'select public.alert_unclosed_day()');
end $$;

-- who may call what
revoke execute on function public.notify_check_secret(text), public.notify_keys(), public.notify_save_keys(text, text),
  public.push_targets(text, uuid), public.push_done(bigint[], bigint[]),
  public.notify(text, text, text, text, uuid), public.alert_unclosed_day(),
  public.alert_bills(), public.alert_day_close(), public.alert_low_stock(), public.alert_problem(), public.alert_new_account()
  from public, anon, authenticated;
grant execute on function public.notify_check_secret(text), public.notify_keys(), public.notify_save_keys(text, text),
  public.push_targets(text, uuid), public.push_done(bigint[], bigint[]) to service_role;
revoke execute on function public.save_push_subscription(text, text, text, text), public.delete_push_subscription(text),
  public.vapid_public_key(), public.notify_me_test() from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.delete_push_subscription(text),
  public.vapid_public_key(), public.notify_me_test() to authenticated;
