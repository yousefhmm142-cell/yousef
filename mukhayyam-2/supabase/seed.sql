-- Mukhayyam 2: starting data taken from the paper forms.
-- People are added without phone numbers; the admin adds each phone and creates the login later.

insert into public.work_schedules (name, start_time, end_time) values
  ('دوام كامل', '08:00', '17:00'),
  ('بطالة', '08:00', '14:00');
-- The generation site works all seven days and has its own sheet.
insert into public.work_schedules (name, start_time, end_time, work_days) values
  ('موقع التوليد', '08:00', '17:00', '{6,0,1,2,3,4,5}'),
  ('بطالة مع الجمعة', '08:00', '14:00', '{6,0,1,2,3,4,5}');

insert into public.app_settings default values;

insert into public.fuel_types (name, sort_order) values
  ('سولار صناعي', 1),
  ('سولار إسرائيلي', 2);

insert into public.zones (name, sort_order) values
  ('المخيم القديم', 1),
  ('المخيم الجديد', 2),
  ('الرازي', 3),
  ('الأبراج', 4),
  ('شوافع القديم', 5),
  ('شوافع الجديد', 6);

insert into public.task_types (name, sort_order, is_active) values
  ('شد وتوصيل كوابل', 1, true),
  ('تفتيش', 2, true),
  ('تركيب اشتراك', 3, true),
  ('تبديل ساعة', 4, true),
  ('رفع وتنزيل قدرة', 5, false),
  ('فحص ساعة', 6, true),
  ('تعديل أحمال', 7, true),
  ('نقل اشتراك', 8, true),
  ('فصل ووصل', 9, false),
  ('صيانات عامة', 10, true),
  ('إضافة مشترك', 11, false),
  ('إعادة شبك', 12, true),
  ('فصل خط', 15, true),
  ('تغذية طبلون', 16, false),
  ('رفع قدرة', 5, true),
  ('تنزيل قدرة', 5, true)
on conflict(name) do nothing;

insert into public.attendance_points (name) values ('المكتب');

insert into public.employees (full_name, role, schedule_id)
select v.full_name, v.role::public.user_role, s.id
from (values
  ('رامي أبو عجوة', 'manager'),
  ('قصي الشافعي', 'technician'),
  ('مجد عاشور', 'technician'),
  ('بشار الشافعي', 'technician'),
  ('أحمد طعيمة', 'technician'),
  ('بشار خطاب', 'technician')
) as v (full_name, role)
cross join public.work_schedules s
where s.name = 'دوام كامل';
