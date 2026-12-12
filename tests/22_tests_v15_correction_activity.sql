-- v15 checks: stock correction + activity log. Run with psql -1 -f (one transaction); the last step raises
-- an error carrying the results, so nothing is saved.
insert into public.pos_devices (name, token_hash, pair_code, status) values ('Test POS v15', 'hash-v15', '915915', 'approved');
insert into public.pos_sessions (session_id, device_id, user_id)
  select '15151515-1515-1515-1515-151515151515', (select id from public.pos_devices where token_hash = 'hash-v15'), id
    from public.profiles where username = 'bumbum';
select set_config('t.staff', (select id::text from public.profiles where username = 'bumbum'), true),
       set_config('t.admin', (select id::text from public.profiles where role = 'owner' and active limit 1), true),
       set_config('t.pid', (select id::text from public.products where active order by id limit 1), true);
set local role authenticated;
do $t$
declare
  u_staff uuid := current_setting('t.staff')::uuid;
  u_admin uuid := current_setting('t.admin')::uuid;
  pid bigint := current_setting('t.pid')::bigint;
  out text := ''; m public.stock_moves; now_qty numeric; n int; k text;
  as_user text;
begin
  -- staff: put 1300 in by mistake, cannot correct
  perform set_config('request.jwt.claim.sub', u_staff::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_staff, 'session_id', '15151515-1515-1515-1515-151515151515')::text, true);
  perform public.stock_in(pid, 1300, 'typo test');
  begin perform public.correct_stock(pid, 1000, 'WRONG_ENTRY', null); out := out || 'FAIL staff corrected' || E'\n';
  exception when others then out := out || 'staff correction refused: ' || sqlerrm || E'\n'; end;
  begin perform * from public.activity_log(); out := out || 'FAIL staff read activity' || E'\n';
  exception when others then out := out || 'staff activity refused: ' || sqlerrm || E'\n'; end;

  perform set_config('request.jwt.claim.sub', u_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_admin)::text, true);
  select qty into now_qty from public.stock_on_hand where product_id = pid;
  m := public.correct_stock(pid, now_qty - 300, 'WRONG_ENTRY', 'typed 1300, was 1000');
  out := out || 'owner corrects -300: move=' || m.qty || ' reason=' || m.reason || ' note=' || m.note || E'\n';
  select qty into n from public.stock_on_hand where product_id = pid;
  out := out || 'stock now = before - 300: ' || (n = now_qty - 300) || E'\n';
  begin perform public.correct_stock(pid, now_qty - 300, 'WEIGHT_ERROR', null); out := out || 'FAIL same qty accepted' || E'\n';
  exception when others then out := out || 'same stock refused: ' || sqlerrm || E'\n'; end;
  begin perform public.correct_stock(pid, 5, 'OTHER', ' '); out := out || 'FAIL other w/o note' || E'\n';
  exception when others then out := out || 'other without note refused: ' || sqlerrm || E'\n'; end;
  begin perform public.correct_stock(pid, -1, 'WRONG_ENTRY', null); out := out || 'FAIL negative' || E'\n';
  exception when others then out := out || 'negative refused: ' || sqlerrm || E'\n'; end;
  begin perform public.correct_stock(pid, 5, 'BLAH', null); out := out || 'FAIL bad reason' || E'\n';
  exception when others then out := out || 'bad reason refused: ' || sqlerrm || E'\n'; end;
  m := public.correct_stock(pid, 0, 'SHELF_COUNT', null);
  out := out || 'correct to 0 works: ' || ((select qty from public.stock_on_hand where product_id = pid) = 0) || E'\n';

  select count(*) into n from public.activity_log(200);
  out := out || 'activity rows: ' || n || E'\n';
  select string_agg(distinct kind, ',') into k from public.activity_log(200);
  out := out || 'kinds: ' || k || E'\n';
  select count(*) into n from public.activity_log(200, null, u_staff);
  select string_agg(distinct coalesce(actor_id::text,'null'), ',') into as_user from public.activity_log(200, null, u_staff);
  out := out || 'filter by staff: ' || n || ' rows, only staff: ' || (as_user = u_staff::text) || E'\n';
  select count(*) into n from public.activity_log(200, null, null, array['CORRECTION']);
  out := out || 'filter CORRECTION: ' || n || ' (expect 2)' || E'\n';
  select count(*) into n from public.activity_people();
  out := out || 'people: ' || n || E'\n';
  raise exception 'RESULT:%', E'\n' || out;
end $t$;
