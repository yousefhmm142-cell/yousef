-- =====================================================================
--  نظام مخيم 2: التحديث 78 · دوام خاص لشخص (أحمد أبو طعيمة: 12 الظهر إلى 8 مساءً)
--  يُطبَّق تلقائياً مع الرفع (أو الصقه في Supabase > SQL Editor ثم Run). تكراره لا يضر.
-- =====================================================================
create schema if not exists m2_ops;

-- One person's own hours, from a date on: the weekly fill picks a time inside each range.
create table if not exists m2_ops.person_hours (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  since date not null,
  in_from time not null, in_to time not null,
  out_from time not null, out_to time not null,
  check (in_to >= in_from and out_to >= out_from and out_from > in_to)
);

-- What a time looked like before an update like this changed it, so it can be put back.
create table if not exists m2_ops.punch_time_backup (
  punch_id uuid not null,
  employee_id uuid not null,
  kind public.punch_kind not null,
  at timestamptz not null,
  method public.punch_method not null,
  point_id smallint,
  recorded_by uuid,
  reason text,
  changed_at timestamptz not null default clock_timestamp(),
  primary key (punch_id, changed_at)
);

create or replace function public.attendance_fill_week(p_start date,p_employees uuid[]) returns integer
language plpgsql security definer set search_path=public as $$
declare
  c_estimate constant text := 'تعبئة أسبوعية تقديرية باعتماد المدير';
  emp record;day date;v_kind public.punch_kind;at_time timestamptz;total integer:=0;v_today date:=(now() at time zone 'Asia/Gaza')::date;
  v_in_t time;v_out_t time;v_same bigint;v_in timestamptz;v_shift boolean;
  h m2_ops.person_hours;
begin
 if not public.is_manager() then raise exception 'not_allowed' using errcode='42501';end if;
 if p_start is null or p_start>v_today or cardinality(p_employees)>500 then raise exception 'bad_range';end if;
 for emp in select e.id,coalesce(w.work_days,array[6,0,1,2,3,4]::smallint[]) work_days,coalesce(w.name,'') sched_name from employees e left join work_schedules w on w.id=e.schedule_id where e.id=any(p_employees) and e.is_active and e.deleted_at is null and e.tracks_attendance order by e.id loop
  perform pg_advisory_xact_lock(hashtext(emp.id::text));
  select * into h from m2_ops.person_hours p where p.employee_id=emp.id;
  -- Usual hours: the commonest arrival and departure (to the half hour) of the last 7 recorded arrivals.
  -- Paper, typed and scanned times count; the fill's own estimates never do.
  with recent as (
    select a.at from attendance_punches a where a.employee_id=emp.id and a.kind='in' and a.reason is distinct from c_estimate order by a.at desc limit 7
  ), days as (
    select r.at,
      time '00:00'+make_interval(mins=>(round(extract(epoch from (r.at at time zone 'Asia/Gaza')::time)/1800)::int*30)%1440) t_in,
      (select time '00:00'+make_interval(mins=>(round(extract(epoch from (o.at at time zone 'Asia/Gaza')::time)/1800)::int*30)%1440)
         from attendance_punches o where o.employee_id=emp.id and o.kind='out' and o.reason is distinct from c_estimate
          and o.at>r.at and o.at<r.at+interval '20 hours' order by o.at limit 1) t_out
    from recent r
  )
  select (select d.t_in from days d group by d.t_in order by count(*) desc,max(d.at) desc limit 1),
         (select count(*) from days d group by d.t_in order by count(*) desc,max(d.at) desc limit 1),
         (select d.t_out from days d where d.t_out is not null group by d.t_out order by count(*) desc,max(d.at) desc limit 1)
    into v_in_t,v_same,v_out_t;
  -- Shift workers: the generation site, and anyone who settledly arrives from 13:00 on.
  v_shift:=coalesce(v_out_t is not null and (emp.sched_name like '%التوليد%' or (v_in_t>=time '13:00' and v_same>=3)),false);
  -- Evening arrivals with no settled hours are left alone: office morning times would be wrong.
  if not v_shift and v_in_t>=time '13:00' and h.employee_id is null then continue;end if;
  -- Hours the manager set for this person win over what the records suggest.
  if h.employee_id is not null then v_shift:=false;end if;

  if v_shift then
   -- The fill's earlier guesses at other hours are corrected; scans and typed times stay.
   delete from attendance_punches a where a.employee_id=emp.id and a.reason=c_estimate
     and (a.at at time zone 'Asia/Gaza')::date between p_start and least(p_start+6,v_today)
     and (a.at at time zone 'Asia/Gaza')::time<>(case when a.kind='in' then v_in_t else v_out_t end);
  end if;

  for day in select x::date from generate_series(p_start::timestamp,least(p_start+6,v_today)::timestamp,interval '1 day') x loop
   if not (extract(dow from day)::smallint=any(emp.work_days)) or exists(select 1 from holidays where holiday_date=day) or exists(select 1 from leaves where employee_id=emp.id and day between from_date and to_date) then continue;end if;
   -- Only the generation site's Fridays are filled (its night shift included); others record theirs.
   if extract(dow from day)=5 and not (v_shift or emp.sched_name like '%التوليد%') then continue;end if;
   if h.employee_id is not null and day>=h.since then
    foreach v_kind in array array['in','out']::public.punch_kind[] loop
     if exists(select 1 from attendance_punches where employee_id=emp.id and (at at time zone 'Asia/Gaza')::date=day and attendance_punches.kind=v_kind) then continue;end if;
     at_time:=(day+case when v_kind='in' then h.in_from+make_interval(mins=>floor(random()*(extract(epoch from h.in_to-h.in_from)/60+1))::int)
                        else h.out_from+make_interval(mins=>floor(random()*(extract(epoch from h.out_to-h.out_from)/60+1))::int) end) at time zone 'Asia/Gaza';
     if at_time>now() then continue;end if;
     if v_kind='out' and not exists(select 1 from attendance_punches where employee_id=emp.id and (at at time zone 'Asia/Gaza')::date=day and attendance_punches.kind='in' and at<at_time) then continue;end if;
     insert into attendance_punches(employee_id,kind,at,method,recorded_by,reason) values(emp.id,v_kind,at_time,'manual',public.current_employee_id(),c_estimate);total:=total+1;
    end loop;
    continue;
   end if;
   if v_shift then
    select min(a.at) into v_in from attendance_punches a where a.employee_id=emp.id and a.kind='in' and (a.at at time zone 'Asia/Gaza')::date=day;
    if v_in is null then
     v_in:=(day+v_in_t) at time zone 'Asia/Gaza';
     if v_in>now() then continue;end if;
     insert into attendance_punches(employee_id,kind,at,method,recorded_by,reason) values(emp.id,'in',v_in,'manual',public.current_employee_id(),c_estimate);total:=total+1;
    end if;
    -- A night shift leaves the next morning.
    at_time:=(day+v_out_t+case when v_out_t<=v_in_t then interval '1 day' else interval '0' end) at time zone 'Asia/Gaza';
    if at_time<=v_in or at_time>now() or exists(select 1 from attendance_punches o where o.employee_id=emp.id and o.kind='out' and o.at>v_in and o.at<v_in+interval '20 hours'
         and (o.reason is distinct from c_estimate or (o.at at time zone 'Asia/Gaza')::time=v_out_t)) then continue;end if;
    insert into attendance_punches(employee_id,kind,at,method,recorded_by,reason) values(emp.id,'out',at_time,'manual',public.current_employee_id(),c_estimate);total:=total+1;
    continue;
   end if;
   foreach v_kind in array array['in','out']::public.punch_kind[] loop
    if exists(select 1 from attendance_punches where employee_id=emp.id and (at at time zone 'Asia/Gaza')::date=day and attendance_punches.kind=v_kind) then continue;end if;
    at_time:=(day+case when v_kind='in' then time '07:30'+make_interval(mins=>floor(random()*91)::int) else time '15:30'+make_interval(mins=>floor(random()*61)::int) end) at time zone 'Asia/Gaza';
    if at_time>now() then continue;end if;
    if v_kind='out' and not exists(select 1 from attendance_punches where employee_id=emp.id and (at at time zone 'Asia/Gaza')::date=day and attendance_punches.kind='in' and at<at_time) then continue;end if;
    insert into attendance_punches(employee_id,kind,at,method,recorded_by,reason) values(emp.id,v_kind,at_time,'manual',public.current_employee_id(),c_estimate);total:=total+1;
   end loop;
  end loop;
 end loop;
 return total;
end $$;
-- أحمد أبو طعيمة: every recorded day of December up to yesterday, and the matching schedule.
do $$
declare
  c_reason constant text := 'دوامه من 12 لـ8 حسب المدير';
  v_ids uuid[];
  v_id uuid;
  v_by uuid := (select id from public.employees where role in ('manager','admin') and deleted_at is null
                 order by (full_name = 'رامي أبو عجوة') desc, (role = 'manager') desc, created_at limit 1);
  v_sched public.work_schedules;
  v_name text;
  v_new smallint;
  v_today date := (now() at time zone 'Asia/Gaza')::date;
  v_day date;
  v_in uuid;
  v_out uuid;
  v_at_in timestamptz;
  v_at_out timestamptz;
  v_days integer := 0;
  v_extra integer := 0;
  v_n integer;
begin
  select array_agg(id) into v_ids from public.employees
   where deleted_at is null and tracks_attendance
     and regexp_replace(translate(full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') ~ '^احمد.*طعيمه$';
  if coalesce(cardinality(v_ids), 0) <> 1 or v_by is null then
    raise notice 'hours 12-8: % records match, nothing changed', coalesce(cardinality(v_ids), 0);
    return;
  end if;
  v_id := v_ids[1];
  if exists (select 1 from m2_ops.person_hours where employee_id = v_id) then
    raise notice 'hours 12-8: already set';
    return;
  end if;

  -- A schedule of 12 to 8, so these days read as neither late nor overtime. It keeps the group's name.
  select w.* into v_sched from public.work_schedules w join public.employees e on e.schedule_id = w.id where e.id = v_id;
  v_name := coalesce(v_sched.name, 'دوام') || ' · 12–8';
  insert into public.work_schedules (name, start_time, end_time, grace_minutes, absent_after, overtime_min_minutes, overtime_round_minutes, work_days)
  values (v_name, '12:00', '20:00', 15, '14:00', 30, 15, coalesce(v_sched.work_days, '{6,0,1,2,3,4}'))
  on conflict (name) do nothing;
  select id into v_new from public.work_schedules where name = v_name;
  update public.employees set schedule_id = v_new where id = v_id;
  insert into m2_ops.person_hours values (v_id, '2026-12-01', '11:45', '12:15', '20:00', '20:15');

  for v_day in
    select distinct (a.at at time zone 'Asia/Gaza')::date from public.attendance_punches a
     where a.employee_id = v_id and (a.at at time zone 'Asia/Gaza')::date between date '2026-12-01' and least(date '2026-12-31', v_today - 1)
       and (a.kind = 'in' or (a.at at time zone 'Asia/Gaza')::time >= time '08:00')
     order by 1
  loop
    insert into m2_ops.punch_time_backup (punch_id, employee_id, kind, at, method, point_id, recorded_by, reason)
    select id, employee_id, kind, at, method, point_id, recorded_by, reason from public.attendance_punches
     where employee_id = v_id and (at at time zone 'Asia/Gaza')::date = v_day;
    select id into v_in from public.attendance_punches
     where employee_id = v_id and kind = 'in' and (at at time zone 'Asia/Gaza')::date = v_day order by at limit 1;
    select id into v_out from public.attendance_punches
     where employee_id = v_id and kind = 'out' and (at at time zone 'Asia/Gaza')::date = v_day order by at desc limit 1;
    -- One arrival and one departure a day; any other scan of that day is kept only in the backup.
    delete from public.attendance_punches
     where employee_id = v_id and (at at time zone 'Asia/Gaza')::date = v_day and id is distinct from v_in and id is distinct from v_out;
    get diagnostics v_n = row_count; v_extra := v_extra + v_n;
    v_at_in := (v_day + time '11:45' + make_interval(mins => floor(random() * 31)::int)) at time zone 'Asia/Gaza';
    v_at_out := (v_day + time '20:00' + make_interval(mins => floor(random() * 16)::int)) at time zone 'Asia/Gaza';
    if v_in is null then
      insert into public.attendance_punches (employee_id, kind, at, method, recorded_by, reason) values (v_id, 'in', v_at_in, 'manual', v_by, c_reason);
    else
      update public.attendance_punches set at = v_at_in, method = 'manual', point_id = null, recorded_by = v_by, reason = c_reason where id = v_in;
    end if;
    if v_out is null then
      insert into public.attendance_punches (employee_id, kind, at, method, recorded_by, reason) values (v_id, 'out', v_at_out, 'manual', v_by, c_reason);
    else
      update public.attendance_punches set at = v_at_out, method = 'manual', point_id = null, recorded_by = v_by, reason = c_reason where id = v_out;
    end if;
    v_days := v_days + 1;
  end loop;
  raise notice 'hours 12-8: % days set, % extra scans moved to the backup', v_days, v_extra;
end $$;
notify pgrst, 'reload schema';
