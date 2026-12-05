-- v12b (5 Dec 2026): profile photos.
-- Bucket 'avatars' (public read, 300 KB max, jpeg/webp/png). Each person can only write inside their own folder avatars/<their id>/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 307200, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = 307200, allowed_mime_types = array['image/jpeg', 'image/webp', 'image/png'];

drop policy if exists "avatars: add own" on storage.objects;
drop policy if exists "avatars: change own" on storage.objects;
drop policy if exists "avatars: remove own" on storage.objects;
create policy "avatars: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: change own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: remove own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- save (or clear) my photo; only a picture from my own folder is accepted
create or replace function public.set_my_avatar(p_url text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if p_url is not null and p_url not like 'https://mjqhvmmrynvhrxfponua.supabase.co/storage/v1/object/public/avatars/' || auth.uid()::text || '/%' then
    raise exception 'That picture is not yours';
  end if;
  update profiles set avatar_url = p_url where id = auth.uid();
end $$;
revoke execute on function public.set_my_avatar(text) from public, anon;
grant execute on function public.set_my_avatar(text) to authenticated;
