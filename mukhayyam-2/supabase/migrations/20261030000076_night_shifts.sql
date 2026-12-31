-- =====================================================================
--  نظام مخيم 2: التحديث 75 · ورديات الليل، وكشف موقع التوليد الورقي (19–24/12)
--  يُطبَّق تلقائياً مع الرفع (أو الصقه في Supabase > SQL Editor ثم Run). تكراره لا يضر.
-- =====================================================================

-- Where "today" starts for someone's scan: midnight, or the arrival of a shift that began yesterday
-- from 13:00 on, is still open, and is less than 14 hours old.
create or replace function public.shift_day_start(p_employee uuid, p_now timestamptz) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce((
    select l.at from (select a.kind, a.at from public.attendance_punches a
                       where a.employee_id = p_employee and a.at <= p_now order by a.at desc limit 1) l
     where l.kind = 'in' and l.at < d.day_start and l.at > p_now - interval '14 hours'
       and (l.at at time zone 'Asia/Gaza')::time >= time '13:00'
  ), d.day_start)
  from (select date_trunc('day', p_now at time zone 'Asia/Gaza') at time zone 'Asia/Gaza' as day_start) d
$$;
revoke all on function public.shift_day_start(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.attendance_punch(
  p_point text, p_token text,
  p_lat double precision default null, p_lng double precision default null, p_acc double precision default null,
  p_peek boolean default false
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_point smallint := public.attendance_point_id(p_point);
  pt public.attendance_points;
  d public.attendance_devices;
  e public.employees;
  v_last public.attendance_punches;
  v_kind public.punch_kind;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Gaza')) at time zone 'Asia/Gaza';
  v_stay constant interval := interval '60 minutes';
  v_dist double precision;
  v_scans integer;
  v_status text := 'recorded';
  v_wait timestamptz;
begin
  if v_point is null then raise exception 'bad_point'; end if;
  select * into pt from public.attendance_points where id = v_point;
  select * into d from public.attendance_devices
    where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and revoked_at is null;
  if not found then raise exception 'unknown_device'; end if;
  select * into e from public.employees where id = d.employee_id;
  if not (e.is_active and e.tracks_attendance) then raise exception 'not_tracked'; end if;

  if not p_peek and not e.punch_anywhere then
    -- Only from the office network, once the manager approved it.
    if pt.network_required and cardinality(pt.allowed_ips) > 0 and not (coalesce(public.client_ip(), '') = any (pt.allowed_ips)) then
      raise exception 'wrong_network';
    end if;
    -- And from the office place, when the manager has set where it is (the phone's own accuracy counts, up to 50 m).
    if pt.lat is not null and not pt.free_punch then
      if p_lat is null or p_lng is null then raise exception 'need_location'; end if;
      v_dist := public.distance_m(pt.lat, pt.lng, p_lat, p_lng);
      if v_dist - least(greatest(coalesce(p_acc, 0), 0), 50) > pt.radius_m then
        raise exception 'too_far:%', round(v_dist);
      end if;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext(e.id::text));
  -- A shift still open from yesterday afternoon or night is finished by this scan.
  v_day_start := public.shift_day_start(e.id, now());
  select * into v_last from public.attendance_punches
    where employee_id = e.id and at >= v_day_start order by at desc limit 1;
  -- The departure that closed last night's shift does not use up one of today's two scans.
  select count(*) into v_scans from public.attendance_punches p
    where p.employee_id = e.id and p.at >= v_day_start and (pt.free_punch or p.method = 'qr')
      and (p.kind = 'in' or exists (select 1 from public.attendance_punches i
             where i.employee_id = e.id and i.kind = 'in' and i.at >= v_day_start and i.at < p.at));

  if found and v_last.kind = 'in' then v_kind := 'out'; else v_kind := 'in'; end if;
  if v_scans >= 2 then
    v_status := 'full';
  elsif not pt.free_punch and v_last.at is not null and v_last.at > now() - interval '2 minutes' then
    v_status := 'repeat';
  elsif not pt.free_punch and v_kind = 'out' and v_last.at > now() - v_stay then
    v_status := 'wait';
    v_wait := v_last.at + v_stay;
  end if;

  if v_status = 'recorded' and not p_peek then
    insert into public.attendance_punches (employee_id, kind, at, method, point_id)
      values (e.id, v_kind, now(), 'qr', v_point);
  elsif v_status = 'recorded' then
    v_status := 'ready';
  end if;
  if not p_peek then update public.attendance_devices set last_used_at = now() where id = d.id; end if;

  return jsonb_build_object(
    'name', e.full_name,
    'repeat', v_status = 'repeat',
    'status', v_status,
    'next', v_kind,
    'wait_until', v_wait,
    'punches', coalesce((
      select jsonb_agg(jsonb_build_object('kind', p.kind, 'at', p.at) order by p.at)
      from public.attendance_punches p where p.employee_id = e.id and p.at >= v_day_start), '[]'::jsonb)
  );
end $$;

create or replace function public.attendance_fill_week(p_start date,p_employees uuid[]) returns integer
language plpgsql security definer set search_path=public as $$
declare emp record;day date;v_kind public.punch_kind;at_time timestamptz;total integer:=0;v_today date:=(now() at time zone 'Asia/Gaza')::date;
begin
 if not public.is_manager() then raise exception 'not_allowed' using errcode='42501';end if;
 if p_start is null or p_start>v_today or cardinality(p_employees)>500 then raise exception 'bad_range';end if;
 for emp in select e.id,coalesce(w.work_days,array[6,0,1,2,3,4]::smallint[]) work_days from employees e left join work_schedules w on w.id=e.schedule_id where e.id=any(p_employees) and e.is_active and e.deleted_at is null and e.tracks_attendance order by e.id loop
  -- Evening and night shifts are not guessed: office morning times would be wrong for them.
  if (select count(*) from attendance_punches where employee_id=emp.id and attendance_punches.kind='in' and at>now()-interval '30 days'
        and (at at time zone 'Asia/Gaza')::time>=time '13:00') >= 3 then continue;end if;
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

-- Shift workers arrive late in the day: nobody on these hours is «absent» before the day is over.
update public.work_schedules set absent_after = '23:59' where name in ('موقع التوليد', 'بطالة مع الجمعة');

-- The generation site's paper sheet, 19 to 24 December 2026, typed in as written.
do $$
declare
  v_by uuid := (select id from public.employees where role in ('manager','admin') and deleted_at is null
                 order by (full_name = 'رامي أبو عجوة') desc, (role = 'manager') desc, created_at limit 1);
  r record;
  v_id uuid;
  v_day date;
  v_in timestamptz;
  v_out timestamptz;
  i integer;
  v_added integer;
  v_replaced integer;
begin
  -- A new database has nobody to type it for.
  if v_by is null or not exists (select 1 from public.work_schedules where name = 'موقع التوليد') then return; end if;
  for r in
    select * from (values
      (1, '^محمد.*دباغ',       array['07:00','07:00','07:00','07:00','07:00','07:00']::time[], array['16:30','16:00','18:00','17:00','23:30','16:00']::time[], false),
      (2, '^اسامه.*شافعي',     array['15:00','15:00','15:00','15:00','15:00','15:00']::time[], array['00:00','00:30','00:30','00:00','01:00','00:00']::time[], true),
      (3, '^محمد.*رامي.*عجوه', array['23:00','23:00','23:00','23:00','23:00','23:00']::time[], array['07:30','07:30','07:30','07:30','08:00','08:00']::time[], true),
      (4, '^حماده.*عجله',      array['22:00','22:00','22:00','22:00','22:00','22:00']::time[], array['07:00','07:00','07:00','07:00','07:00','07:00']::time[], true)
    ) as t(n, pattern, ins, outs, overnight)
    order by n
  loop
    select e.id into v_id from public.employees e
     where e.deleted_at is null and e.tracks_attendance
       and regexp_replace(translate(e.full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') ~ r.pattern
     order by e.is_active desc, (select count(*) from public.attendance_punches a where a.employee_id = e.id) desc, e.created_at
     limit 1;
    if v_id is null then raise notice 'paper sheet, person %: not found', r.n; continue; end if;
    v_added := 0;
    -- The paper replaces the weekly fill's estimates, never a scan or a time the manager typed.
    -- All of them go first, so none of them hides a departure the paper gives.
    delete from public.attendance_punches a
     where a.employee_id = v_id and a.reason = 'تعبئة أسبوعية تقديرية باعتماد المدير'
       and (a.at at time zone 'Asia/Gaza')::date between date '2026-12-19' and date '2026-12-24';
    get diagnostics v_replaced = row_count;
    for i in 1..6 loop
      v_day := date '2026-12-19' + (i - 1);
      v_out := ((v_day + case when r.overnight then 1 else 0 end) + r.outs[i]) at time zone 'Asia/Gaza';

      select min(a.at) into v_in from public.attendance_punches a
       where a.employee_id = v_id and a.kind = 'in' and (a.at at time zone 'Asia/Gaza')::date = v_day;
      if v_in is null then
        v_in := (v_day + r.ins[i]) at time zone 'Asia/Gaza';
        insert into public.attendance_punches (employee_id, kind, at, method, recorded_by, reason)
        values (v_id, 'in', v_in, 'manual', v_by, 'من الكشف الورقي');
        v_added := v_added + 1;
      end if;
      if v_out > v_in and not exists (select 1 from public.attendance_punches a
            where a.employee_id = v_id and a.kind = 'out' and a.at > v_in and a.at < v_in + interval '20 hours'
              and a.reason is distinct from 'تعبئة أسبوعية تقديرية باعتماد المدير') then
        insert into public.attendance_punches (employee_id, kind, at, method, recorded_by, reason)
        values (v_id, 'out', v_out, 'manual', v_by, 'من الكشف الورقي');
        v_added := v_added + 1;
      end if;
    end loop;
    raise notice 'paper sheet, person %: % times added, % estimates replaced', r.n, v_added, v_replaced;
  end loop;
end $$;
notify pgrst, 'reload schema';
