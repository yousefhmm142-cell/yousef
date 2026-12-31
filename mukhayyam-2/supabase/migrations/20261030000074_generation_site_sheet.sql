-- =====================================================================
--  نظام مخيم 2: التحديث 73 · كشف موظفي موقع التوليد لحالهم (والجمعة معهم)
--  يُطبَّق تلقائياً مع الرفع (أو الصقه في Supabase > SQL Editor ثم Run). تكراره لا يضر.
-- =====================================================================

-- The weekly fill now follows each person's own work days: Friday only for those who work it.
create or replace function public.attendance_fill_week(p_start date,p_employees uuid[]) returns integer
language plpgsql security definer set search_path=public as $$
declare emp record;day date;v_kind public.punch_kind;at_time timestamptz;total integer:=0;v_today date:=(now() at time zone 'Asia/Gaza')::date;
begin
 if not public.is_manager() then raise exception 'not_allowed' using errcode='42501';end if;
 if p_start is null or p_start>v_today or cardinality(p_employees)>500 then raise exception 'bad_range';end if;
 for emp in select e.id,coalesce(w.work_days,array[6,0,1,2,3,4]::smallint[]) work_days from employees e left join work_schedules w on w.id=e.schedule_id where e.id=any(p_employees) and e.is_active and e.deleted_at is null and e.tracks_attendance order by e.id loop
  perform pg_advisory_xact_lock(hashtext(emp.id::text));
  for day in select x::date from generate_series(p_start::timestamp,least(p_start+6,v_today)::timestamp,interval '1 day') x loop
   if not (extract(dow from day)::smallint=any(emp.work_days)) or exists(select 1 from holidays where holiday_date=day) or exists(select 1 from leaves where employee_id=emp.id and day between from_date and to_date) then continue;end if;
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

-- The generation site has its own hours (the office's times, all seven days) and its own sheet.
do $$
declare
  v_full public.work_schedules;
  v_site smallint;
  p record;
  v_id uuid;
begin
  -- A new database gets its schedules, and no people, from seed.sql.
  select * into v_full from public.work_schedules
   where name not like '%بطالة%' and name <> 'موقع التوليد' order by (name = 'دوام كامل') desc, id limit 1;
  if v_full.id is null then return; end if;

  insert into public.work_schedules (name, start_time, end_time, grace_minutes, absent_after, overtime_min_minutes, overtime_round_minutes, work_days)
  values ('موقع التوليد', v_full.start_time, v_full.end_time, v_full.grace_minutes, v_full.absent_after,
          v_full.overtime_min_minutes, v_full.overtime_round_minutes, '{6,0,1,2,3,4,5}')
  on conflict (name) do nothing;
  select id into v_site from public.work_schedules where name = 'موقع التوليد';

  for p in
    select * from (values
      (1, 'محمد أبو دباغ',        'محمد%دباغ%',      'مدير موقع التوليد'),
      (2, 'أسامة سالم الشافعي',   'اسامه%شافعي%',    null),
      (3, 'محمد رامي أبو عجوة',   'محمد%رامي%عجوه%', null),
      (4, 'حمادة محمد العجلة',    'حماده%عجله%',     null)
    ) as t(n, full_name, pattern, job_title)
    order by n
  loop
    -- Someone already in the system (hamza, taa marbuta and spaces ignored) keeps their record.
    select e.id into v_id
      from public.employees e
     where e.deleted_at is null
       and regexp_replace(translate(e.full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') like p.pattern
     order by e.is_active desc,
              exists (select 1 from public.attendance_devices d where d.employee_id = e.id and d.revoked_at is null) desc,
              (select max(a.at) from public.attendance_punches a where a.employee_id = e.id) desc nulls last,
              (e.auth_user_id is not null) desc, e.created_at
     limit 1;

    if v_id is null then
      insert into public.employees (full_name, role, schedule_id, tracks_attendance, is_active, job_title)
      values (p.full_name, 'staff', v_site, true, true, p.job_title);
      raise notice 'generation site, person %: added', p.n;
    else
      update public.employees set
        schedule_id = v_site,
        tracks_attendance = true,
        -- A switched-off person with a login stays off: giving access back is the manager's call.
        is_active = is_active or auth_user_id is null,
        job_title = coalesce(p.job_title, job_title)
      where id = v_id;
      raise notice 'generation site, person %: moved (active: %)', p.n, (select is_active from public.employees where id = v_id);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
