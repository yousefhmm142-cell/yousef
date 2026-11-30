-- Update 57: add the two area task types. Safe to repeat.
-- Area-based field work uses the same task records and delivery workflow.
insert into public.task_types(name,sort_order)
values ('القراءات',220),('متابعة تحصيل',221)
on conflict(name) do nothing;
