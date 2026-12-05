-- v11b (5 Dec 2026): tidy-ups from Supabase's security advisor
-- * log_product_change is a trigger helper: nobody should be able to call it directly
-- * fixed search_path on two helper functions
revoke execute on function public.log_product_change() from public, anon, authenticated;
alter function public.guard_price_delete() set search_path = public;
alter function public.all_permissions() set search_path = public;
