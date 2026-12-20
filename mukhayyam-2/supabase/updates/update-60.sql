-- =====================================================================
--  نظام مخيم 2: التحديث 60 · «فك ساعة فحص» و«تركيب ساعة فحص» يصيران بنداً واحداً «فحص ساعة»
--  يُطبَّق تلقائياً مع الرفع. تكراره لا يضر.
-- =====================================================================
do $$
declare keep_id smallint; old_ids smallint[];
begin
  select id into keep_id from public.task_types where name = 'فحص ساعة';
  select coalesce(array_agg(id), '{}') into old_ids from public.task_types where name in ('فك ساعة فحص', 'تركيب ساعة فحص');
  if keep_id is null and cardinality(old_ids) > 0 then
    update public.task_types set name = 'فحص ساعة', is_active = true where id = old_ids[1] returning id into keep_id;
    old_ids := old_ids[2:];
  end if;
  if keep_id is null then
    insert into public.task_types (name, sort_order) values ('فحص ساعة', (select coalesce(max(sort_order), 0) + 1 from public.task_types)) returning id into keep_id;
  end if;
  update public.task_types set is_active = true where id = keep_id;
  if cardinality(old_ids) > 0 then
    -- The row guards only let an assignee or a manager session change a task; this is a system migration.
    alter table public.tasks disable trigger tasks_guard;
    alter table public.tasks disable trigger tasks_seal_references;
    update public.tasks set task_type_id = keep_id where task_type_id = any (old_ids);
    alter table public.tasks enable trigger tasks_guard;
    alter table public.tasks enable trigger tasks_seal_references;
    delete from public.task_types where id = any (old_ids);
  end if;
end $$;
