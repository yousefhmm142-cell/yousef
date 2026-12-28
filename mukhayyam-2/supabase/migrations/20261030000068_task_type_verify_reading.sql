-- Update 67: new task type «التأكد من قراءة». Safe to repeat.
insert into public.task_types(name,sort_order) values ('التأكد من قراءة',222)
on conflict(name) do nothing;
