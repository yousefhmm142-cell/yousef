-- =====================================================================
--  نظام مخيم 2: التحديث 71 · أوقات تعبئة الأسبوع، ومصطفى فرحات مع الموظفين
--  يُطبَّق تلقائياً مع الرفع (أو الصقه في Supabase > SQL Editor ثم Run). تكراره لا يضر.
-- =====================================================================

-- The weekly fill: arrival between 7:30 and 9:00, departure between 3:30 and 4:30. Existing records stay as they are.
create or replace function public.attendance_fill_week(p_start date,p_employees uuid[]) returns integer
language plpgsql security definer set search_path=public as $$
declare emp record;day date;v_kind public.punch_kind;at_time timestamptz;total integer:=0;v_today date:=(now() at time zone 'Asia/Gaza')::date;
begin
 if not public.is_manager() then raise exception 'not_allowed' using errcode='42501';end if;
 if p_start is null or p_start>v_today or cardinality(p_employees)>500 then raise exception 'bad_range';end if;
 for emp in select e.id,coalesce(w.work_days,array[6,0,1,2,3,4]::smallint[]) work_days from employees e left join work_schedules w on w.id=e.schedule_id where e.id=any(p_employees) and e.is_active and e.deleted_at is null and e.tracks_attendance order by e.id loop
  perform pg_advisory_xact_lock(hashtext(emp.id::text));
  for day in select x::date from generate_series(p_start::timestamp,least(p_start+6,v_today)::timestamp,interval '1 day') x loop
   if extract(dow from day)=5 or not (extract(dow from day)::smallint=any(emp.work_days)) or exists(select 1 from holidays where holiday_date=day) or exists(select 1 from leaves where employee_id=emp.id and day between from_date and to_date) then continue;end if;
   foreach v_kind in array array['in','out']::public.punch_kind[] loop
    if exists(select 1 from attendance_punches where employee_id=emp.id and (at at time zone 'Asia/Gaza')::date=day and attendance_punches.kind=v_kind) then continue;end if;
    at_time:=(day+case when v_kind='in' then time '07:30'+make_interval(mins=>floor(random()*91)::int) else time '15:30'+make_interval(mins=>floor(random()*61)::int) end) at time zone 'Asia/Gaza';
    if at_time>now() then continue;end if;
    if v_kind='out' and not exists(select 1 from attendance_punches where employee_id=emp.id and (at at time zone 'Asia/Gaza')::date=day and attendance_punches.kind='in' and at<at_time) then continue;end if;
    insert into attendance_punches(employee_id,kind,at,method,recorded_by,reason) values(emp.id,v_kind,at_time,'manual',public.current_employee_id(),'تعبئة أسبوعية تقديرية باعتماد المدير');total:=total+1;
   end loop;
  end loop;
 end loop;
 return total;
end $$;

-- مصطفى فرحات belongs on the employees' sheet, not on the «بطالة» one.
do $$
declare
  v_full smallint := (select id from public.work_schedules where name not like '%بطالة%' order by (name = 'دوام كامل') desc, id limit 1);
  v_names text[] := array['مصطفيفرحات', 'مصطفيسامحفرحات'];
  v_keep uuid;
begin
  -- He was entered from two lists under two spellings of his name. Keep the record he really uses.
  select e.id into v_keep from public.employees e
   where e.is_active and e.deleted_at is null
     and regexp_replace(translate(e.full_name, 'أإآىـ', 'اااي'), '\s+', '', 'g') = any (v_names)
   order by exists (select 1 from public.attendance_devices d where d.employee_id = e.id and d.revoked_at is null) desc,
            (select max(p.at) from public.attendance_punches p where p.employee_id = e.id and p.method <> 'manual') desc nulls last,
            (e.auth_user_id is not null) desc, e.created_at
   limit 1;
  if v_keep is null or v_full is null then raise notice 'مصطفى فرحات: nothing to move'; return; end if;
  update public.employees set schedule_id = v_full, tracks_attendance = true where id = v_keep;
  -- A second record of the same person keeps its history but leaves the sheets.
  update public.employees e set tracks_attendance = false
   where e.id <> v_keep and e.is_active and e.deleted_at is null and e.tracks_attendance
     and regexp_replace(translate(e.full_name, 'أإآىـ', 'اااي'), '\s+', '', 'g') = any (v_names);
end $$;
notify pgrst, 'reload schema';
