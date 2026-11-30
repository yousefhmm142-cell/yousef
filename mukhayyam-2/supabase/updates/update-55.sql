-- Update 55: task type choices. Safe to repeat.
-- Retire old choices without changing the task history that references them.
update public.task_types set is_active=false
 where is_active and name in ('رفع وتنزيل قدرة','فصل ووصل','إضافة مشترك','تغذية طبلون');

-- Fresh installations seed the same catalog after migrations.
insert into public.task_types(name,sort_order)
select choice.name, old.sort_order
from public.task_types old cross join (values ('رفع قدرة'),('تنزيل قدرة')) choice(name)
where old.name='رفع وتنزيل قدرة'
on conflict(name) do update set is_active=true where not task_types.is_active;

notify pgrst,'reload schema';
