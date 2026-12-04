-- v8: bill number restarts every day and shows the date (CMA, 4 Dec 2026)
-- Format: JFM/DDMMYY/NNN  e.g. JFM/041226/001 = first bill of 4 Dec 2026 (14 characters; GST limit is 16).
-- The date in the number is the bill's own date (an offline bill keeps the day it was made).
-- Old bills keep their old numbers.

-- the serial is now per day, not per financial year. bill_no stays unique (that is the real guarantee);
-- the old (fy, seq) rule goes because seq now restarts daily.
alter table public.bills drop constraint if exists bills_fy_seq_key;

comment on table public.bill_counters is 'Bill number counters. Key D2026-12-04 = that day''s counter (from v8). Older rows keyed by financial year are history.';

-- switch every billing function that hands out numbers
do $$
declare f record; src text;
begin
  for f in select p.oid, pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc like '%bill_counters%' and p.prosrc like '%v_day%'
  loop
    src := f.def;
    src := replace(src, 'insert into bill_counters (fy, last_seq) values (v_fy, 1)',
                        'insert into bill_counters (fy, last_seq) values (''D'' || v_day::text, 1)');
    src := replace(src, '''JFM/'' || v_fy || ''/'' || lpad(v_seq::text, 6, ''0'')',
                        '''JFM/'' || to_char(v_day, ''DDMMYY'') || ''/'' || lpad(v_seq::text, 3, ''0'')');
    if src = f.def then raise exception 'bill number code not found in %', f.oid::regprocedure; end if;
    execute src;
  end loop;
end $$;

-- Older billing functions (before offline support) must not hand out old-style numbers any more
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc like '%bill_counters%' and p.prosrc not like '%v_day%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.oid::regprocedure);
  end loop;
end $$;
