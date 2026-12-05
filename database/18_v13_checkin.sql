-- v13: "Galla chalu ho gaya!" - a desi good-morning notification when a cashier opens the billing app.
-- Plain English:
--  * The billing app calls staff_checkin() when a cashier's app opens (or comes back to the screen).
--  * The server writes one row per cashier per day (India date). Only the FIRST one each day sends a notification,
--    so reopening the app 20 times still gives one ping.
--  * "Cashier" = any login whose role does not get alerts (owner / CMA logins never trigger it,
--    so Titu or Manish billing parchis at night does not ping anyone).
--  * Goes to everyone who gets alerts and has not switched off "Cashier signed in" (kind 'checkin').

create table if not exists public.staff_checkins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  at      timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.staff_checkins enable row level security;
-- no policies: only the function below touches it; admins read it through staff_checkins_today()

create or replace function public.staff_checkin()
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_name text;
  v_day  date := (now() at time zone 'Asia/Kolkata')::date;
  v_time text := ltrim(lower(to_char(now() at time zone 'Asia/Kolkata', 'HH12:MI am')), '0');
  v_new  boolean;
  v_i    int;
  v_titles text[] := array[
    'Galla chalu ho gaya! 💰',
    'Bum bum, dukaan on! 🥁',
    'Shutter up, galla open 🔓',
    'Shubh shuruaat 🪔',
    'Dukaan khul gayi bhaiya 🏪',
    'Chalo, kaam pe lag gaye 💪',
    'Taraazu tayyar, galla tayyar ⚖️',
    'Ghanti baj gayi 🔔'];
  v_bodies text[] := array[
    '{n} counter pe aa gaye — {t}. Bohni ka time!',
    '{n} ne {t} pe sign in kiya. Aaj ka din shuru.',
    '{n} counter sambhal rahe hain — {t}.',
    '{n} ne {t} pe login kiya. Pehle bill ka intezaar.',
    '{n} ready hain counter pe — {t}.',
    '{n} signed in at {t}. Aaj ka target yaad hai?',
    '{n} ne {t} pe shuruaat ki. Aaj badhiya bikri ho!',
    '{n} counter pe — {t}. Chalo, dhanda shuru!'];
begin
  if v_uid is null then return false; end if;
  select coalesce(nullif(trim(pr.full_name), ''), pr.username) into v_name
    from profiles pr join roles r on r.code = pr.role
   where pr.id = v_uid and pr.active and not coalesce(pr.pending, false) and r.active
     and r.code <> 'owner' and not ('alerts' = any (r.permissions));
  if v_name is null then return false; end if;   -- not a cashier (or not active): nothing to do

  insert into staff_checkins (user_id, day) values (v_uid, v_day)
  on conflict do nothing
  returning true into v_new;
  if not coalesce(v_new, false) then return false; end if;   -- already checked in today

  v_i := 1 + floor(random() * array_length(v_titles, 1))::int;
  perform public.notify('checkin', v_titles[v_i],
                        replace(replace(v_bodies[v_i], '{n}', v_name), '{t}', v_time), '/');
  return true;
end $$;

revoke all on function public.staff_checkin() from public, anon;
grant execute on function public.staff_checkin() to authenticated;
revoke all on table public.staff_checkins from anon, authenticated;
