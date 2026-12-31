-- =====================================================================
--  نظام مخيم 2: التحديث 74 · ترتيب كشف البطالة، ومين عنده جمعة
--  يُطبَّق تلقائياً مع الرفع (أو الصقه في Supabase > SQL Editor ثم Run). تكراره لا يضر.
-- =====================================================================
do $$
declare
  v_idle public.work_schedules;
  v_friday smallint;
  p record;
  v_id uuid;
  v_ids uuid[];
  v_count integer;
begin
  -- A new database gets its schedules, and no people, from seed.sql.
  select * into v_idle from public.work_schedules where name = 'بطالة';
  if v_idle.id is null then return; end if;

  insert into public.work_schedules (name, start_time, end_time, grace_minutes, absent_after, overtime_min_minutes, overtime_round_minutes, work_days)
  values ('بطالة مع الجمعة', v_idle.start_time, v_idle.end_time, v_idle.grace_minutes, v_idle.absent_after,
          v_idle.overtime_min_minutes, v_idle.overtime_round_minutes, '{6,0,1,2,3,4,5}')
  on conflict (name) do nothing;
  select id into v_friday from public.work_schedules where name = 'بطالة مع الجمعة';

  -- On the «بطالة» sheet; who works Fridays sits on the hours that have it.
  for p in
    select * from (values
      (1, 'محمد رامي أبو عجوة', '^محمد.*رامي.*عجوه', true),
      (2, 'محمد صيدم',          '^محمد.*صيدا?م',     true),
      (3, 'يوسف مروان حمدان',   '^يوسف.*حمدان',      false)
    ) as t(n, full_name, pattern, friday)
    order by n
  loop
    select e.id into v_id
      from public.employees e
     where e.deleted_at is null
       and regexp_replace(translate(e.full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') ~ p.pattern
     order by e.is_active desc, e.tracks_attendance desc,
              exists (select 1 from public.attendance_devices d where d.employee_id = e.id and d.revoked_at is null) desc,
              (select max(a.at) from public.attendance_punches a where a.employee_id = e.id) desc nulls last,
              (e.auth_user_id is not null) desc, e.created_at
     limit 1;
    if v_id is null then
      insert into public.employees (full_name, role, schedule_id, tracks_attendance, is_active)
      values (p.full_name, 'staff', case when p.friday then v_friday else v_idle.id end, true, true);
      raise notice 'idle sheet, person %: added', p.n;
    else
      update public.employees set
        schedule_id = case when p.friday then v_friday else v_idle.id end,
        tracks_attendance = true,
        is_active = is_active or auth_user_id is null
      where id = v_id;
      raise notice 'idle sheet, person %: moved', p.n;
    end if;
  end loop;

  -- محمد حمدان leaves the sheets; his record and history stay.
  select array_agg(id) into v_ids from public.employees
   where deleted_at is null and regexp_replace(translate(full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') in ('محمدوديعحمدان', 'محمدحمدان');
  if v_ids is null then
    select array_agg(id) into v_ids from public.employees
     where deleted_at is null and tracks_attendance and regexp_replace(translate(full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') ~ '^محمد.*حمدان';
    if cardinality(v_ids) > 1 then v_ids := null; end if;
  end if;
  update public.employees set tracks_attendance = false where id = any (v_ids);
  get diagnostics v_count = row_count;
  raise notice 'off the sheets: % record(s)', v_count;

  -- محسن and ياسين were given by one name: moved only when exactly one person fits, never guessed.
  for p in select * from (values (4, 'محسن'), (5, 'ياسين')) as t(n, part) order by n loop
    -- First name of someone on the sheets, then any part of their name, then anyone active.
    select array_agg(id) into v_ids from public.employees
     where deleted_at is null and is_active and tracks_attendance and (regexp_split_to_array(btrim(full_name), '\s+'))[1] = p.part;
    if v_ids is null then
      select array_agg(id) into v_ids from public.employees
       where deleted_at is null and is_active and tracks_attendance and p.part = any (regexp_split_to_array(btrim(full_name), '\s+'));
    end if;
    if v_ids is null then
      select array_agg(id) into v_ids from public.employees
       where deleted_at is null and is_active and p.part = any (regexp_split_to_array(btrim(full_name), '\s+'));
    end if;
    if cardinality(v_ids) = 1 then
      update public.employees set schedule_id = v_idle.id, tracks_attendance = true where id = v_ids[1];
      raise notice 'idle sheet, person %: moved', p.n;
    else
      raise notice 'idle sheet, person %: NOT moved, % people fit', p.n, coalesce(cardinality(v_ids), 0);
    end if;
  end loop;

  select count(*) into v_count from public.employees
   where deleted_at is null and tracks_attendance and regexp_replace(translate(full_name, 'أإآةىـ', 'اااهي'), '\s+', '', 'g') ~ '^محمد.*عجوه';
  raise notice 'records like person 1 on the sheets: %', v_count;
end $$;
notify pgrst, 'reload schema';
