-- =====================================================================
--  نظام مخيم 2: التحديث 65 · صلاحيات أجزاء المهام (tasks-no-prepare / give / archive / cancel)
--  يُطبَّق تلقائياً مع الرفع. تكراره لا يضر.
-- =====================================================================
create or replace function public.admin_set_pages(p_id uuid, p_pages text[]) returns void
language plpgsql security definer set search_path = public as $$
declare v text[];
begin
  if not public.is_manager() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v
    from unnest(coalesce(p_pages, '{}')) as x
   where x in ('generation', 'distribution', 'tasks', 'attendance', 'stock', 'seal-work', 'readings', 'readings-admin', 'watches',
               'tasks-no-prepare', 'tasks-no-give', 'tasks-no-archive', 'tasks-no-cancel');
  update public.employees set pages = v where id = p_id;
  if not found then raise exception 'missing'; end if;
end $$;
revoke execute on function public.admin_set_pages(uuid, text[]) from anon, public;
grant execute on function public.admin_set_pages(uuid, text[]) to authenticated;
notify pgrst, 'reload schema';
