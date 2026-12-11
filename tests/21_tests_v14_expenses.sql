-- v14 expenses checks. Run with: psql -1 -f (one transaction). The last step raises an error
-- carrying the results, so the whole run is undone and nothing is saved.
-- The counter login must be on an approved POS, so the check makes a test POS + session first.
insert into public.pos_devices (name, token_hash, pair_code, status) values ('Test POS v14', 'hash-v14', '914914', 'approved');
insert into public.pos_sessions (session_id, device_id, user_id)
  select '14141414-1414-1414-1414-141414141414', (select id from public.pos_devices where token_hash = 'hash-v14'), id
    from public.profiles where username = 'bumbum';
select set_config('t.staff', (select id::text from public.profiles where username = 'bumbum'), true),
       set_config('t.admin', (select id::text from public.profiles where role = 'owner' and active limit 1), true);
set local role authenticated;
do $t$
declare
  u_staff uuid := current_setting('t.staff')::uuid;
  u_admin uuid := current_setting('t.admin')::uuid;
  out text := '';
  e public.cash_expenses; e2 public.cash_expenses; e3 public.cash_expenses;
  base numeric; c public.day_closings; n int;
  procedure_ok boolean;
begin
  perform set_config('request.jwt.claim.sub', u_staff::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_staff, 'role', 'authenticated', 'session_id', '14141414-1414-1414-1414-141414141414')::text, true);
  if exists (select 1 from public.day_closings where close_date = public.today_ist()) then raise exception 'RESULT: today already closed on this db, cannot test'; end if;

  e := public.add_expense('TEA', 300, null, 'Coffee packs for machine');
  out := out || 'staff adds tea 300: ok' || E'\n';
  begin perform public.add_expense('SALARY', 2000, '  ', null); out := out || 'FAIL salary w/o name accepted' || E'\n';
  exception when others then out := out || 'salary without name refused: ' || sqlerrm || E'\n'; end;
  begin perform public.add_expense('OTHER', 50, null, null); out := out || 'FAIL other w/o note accepted' || E'\n';
  exception when others then out := out || 'other without note refused: ' || sqlerrm || E'\n'; end;
  begin perform public.add_expense('TEA', 0, null, null); out := out || 'FAIL zero accepted' || E'\n';
  exception when others then out := out || 'zero refused: ' || sqlerrm || E'\n'; end;
  begin perform public.add_expense('PARTY', 10, null, null); out := out || 'FAIL bad category accepted' || E'\n';
  exception when others then out := out || 'bad category refused: ' || sqlerrm || E'\n'; end;
  begin insert into public.cash_expenses (category, amount, created_by) values ('TEA', 5, u_staff); out := out || 'FAIL direct insert allowed' || E'\n';
  exception when others then out := out || 'direct insert refused: ' || sqlerrm || E'\n'; end;
  begin update public.cash_expenses set amount = 1 where id = e.id; get diagnostics n = row_count; out := out || case when n = 0 then 'direct edit changed nothing' else 'FAIL direct edit worked' end || E'\n';
  exception when others then out := out || 'direct edit refused: ' || sqlerrm || E'\n'; end;

  perform public.add_expense('SALARY', 2000, 'Ramesh (advance)', null);
  e2 := public.add_expense('TRANSPORT', 50, null, 'auto');
  e2 := public.cancel_expense(e2.id, 'typed by mistake');
  out := out || 'staff cancels own: ' || (e2.cancelled_at is not null) || E'\n';
  begin perform public.cancel_expense(e2.id, 'again'); out := out || 'FAIL double cancel' || E'\n';
  exception when others then out := out || 'double cancel refused: ' || sqlerrm || E'\n'; end;

  perform set_config('request.jwt.claim.sub', u_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  e3 := public.add_expense('SUPPLIES', 150, 'Kirana', 'Hi-tea cups');
  perform set_config('request.jwt.claim.sub', u_staff::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_staff, 'role', 'authenticated', 'session_id', '14141414-1414-1414-1414-141414141414')::text, true);
  begin perform public.cancel_expense(e3.id, 'not mine'); out := out || 'FAIL staff cancelled admin expense' || E'\n';
  exception when others then out := out || 'staff cancel of other''s refused: ' || sqlerrm || E'\n'; end;
  begin perform public.cancel_expense(e.id, ''); out := out || 'FAIL cancel without reason' || E'\n';
  exception when others then out := out || 'cancel without reason refused: ' || sqlerrm || E'\n'; end;
  select count(*) into n from public.cash_expenses where exp_date = public.today_ist();
  out := out || 'staff can read today''s expenses: ' || n || E'\n';

  select coalesce(sum(total) filter (where payment_mode = 'CASH'), 0) into base from public.bills where bill_date = public.today_ist() and status = 'ACTIVE';
  c := public.close_day(1000, 'test');
  out := out || 'close: expenses=' || c.cash_expenses || ' expected=' || c.expected_cash || ' (cash bills ' || base || ') diff=' || c.difference || E'\n';
  begin perform public.add_expense('TEA', 20, null, null); out := out || 'FAIL add after close' || E'\n';
  exception when others then out := out || 'add after close refused: ' || sqlerrm || E'\n'; end;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  begin perform public.add_expense('TEA', 20, null, null); out := out || 'FAIL logged-out add' || E'\n';
  exception when others then out := out || 'logged-out refused: ' || sqlerrm || E'\n'; end;
  raise exception 'RESULT:%', E'\n' || out;
end $t$;
