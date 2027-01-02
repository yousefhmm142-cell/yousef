-- =====================================================================
--  نظام مخيم 2: التحديث 81 · محاسبتان على الأختام بنفس الوقت
--  يُطبَّق تلقائياً مع الرفع (أو الصقه في Supabase > SQL Editor ثم Run). تكراره لا يضر.
-- =====================================================================
-- (1) صرف دفعتين من نفس الرول بنفس اللحظة كان يعطيهما نفس رقم الدفعة فتُرفض الثانية.
create or replace function public.seal_issue(p_technician uuid, p_issued_on date, p_seals integer[], p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.current_employee_id();
  v_n integer := coalesce(array_length(p_seals, 1), 0);
  v_roll uuid;
  v_rolls integer;
  v_bad integer;
  v_batch uuid;
  v_no integer;
begin
  if not public.has_seals() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_n = 0 or v_n > 100 then raise exception 'no_seals'; end if;
  if (select count(distinct x) from unnest(p_seals) x) <> v_n then raise exception 'duplicate_seal'; end if;
  -- The name can wait: a prepared batch has none until the accountant picks one.
  if p_technician is not null and not exists (select 1 from public.employees where id = p_technician and role = 'technician' and is_active) then
    raise exception 'bad_technician';
  end if;
  if p_issued_on is null or p_issued_on > public.seal_today() + 1 then raise exception 'bad_date'; end if;

  perform 1 from public.seals where seal_no = any (p_seals) order by seal_no for update;
  select x into v_bad from unnest(p_seals) x where not exists (select 1 from public.seals s where s.seal_no = x) limit 1;
  if v_bad is not null then raise exception 'unknown_seal:%', v_bad; end if;
  select s.seal_no into v_bad from public.seals s where s.seal_no = any (p_seals) and s.status <> 'in_stock' order by s.seal_no limit 1;
  if v_bad is not null then raise exception 'not_available:%', v_bad; end if;
  select count(distinct roll_id), min(roll_id::text)::uuid into v_rolls, v_roll from public.seals where seal_no = any (p_seals);
  if v_rolls > 1 then raise exception 'mixed_rolls'; end if;

  -- Two accountants handing out from one roll at once take turns here, so each gets her own batch number.
  perform pg_advisory_xact_lock(hashtext('seal_batch'), hashtext(v_roll::text));
  select coalesce(max(batch_no), 0) + 1 into v_no from public.seal_batches where roll_id = v_roll;
  insert into public.seal_batches (roll_id, batch_no, technician_id, issued_on, note, created_by)
    values (v_roll, v_no, p_technician, p_issued_on, nullif(btrim(coalesce(p_note, '')), ''), v_me)
    returning id into v_batch;
  update public.seals s
     set status = 'issued', batch_id = v_batch, batch_pos = o.pos, technician_id = p_technician,
         issued_on = p_issued_on, used_on = null, details = null, board_no = null, updated_by = v_me
    from unnest(p_seals) with ordinality as o (no, pos)
   where s.seal_no = o.no;
  return jsonb_build_object('batch_id', v_batch, 'batch_no', v_no, 'roll_id', v_roll, 'count', v_n);
end $$;

-- (2) تسجيل ختم سجّله غيرك ولم يظهر على شاشتك بعد كان يمسح تسجيله بصمت.
drop function if exists public.seal_record(integer,text,date,text);
drop function if exists public.seal_record(integer,text,date,text,text,text);
create function public.seal_record(p_seal integer, p_status text, p_date date, p_details text,
  p_seen_status text default null, p_seen_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.current_employee_id();
  s public.seals;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
begin
  if not public.has_seals() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_status not in ('used', 'damaged', 'lost', 'issued') then raise exception 'bad_status'; end if;
  select * into s from public.seals where seal_no = p_seal for update;
  if not found then raise exception 'unknown_seal:%', p_seal; end if;
  if p_date is not null and p_date > public.seal_today() + 1 then raise exception 'bad_date'; end if;
  -- Someone else wrote on this seal and the screen that is saving had not shown it: do not write over it.
  if p_seen_status is not null and s.status in ('used', 'damaged', 'lost') and s.updated_by is distinct from v_me
     and (s.status <> p_seen_status or btrim(coalesce(s.details, '')) <> btrim(coalesce(p_seen_details, '')))
     and not (s.status = p_status and btrim(coalesce(s.details, '')) = coalesce(v_details, '')) then
    raise exception 'seal_changed:%', p_seal;
  end if;
  if p_status = 'issued' then
    -- Undo: back to what it was before the record (issued if it has a batch or a technician, otherwise in the stock).
    update public.seals
       set status = case when s.technician_id is not null or s.batch_id is not null then 'issued' else 'in_stock' end,
           used_on = null, details = null, board_no = null, updated_by = v_me
     where seal_no = p_seal;
  else
    update public.seals
       set status = p_status, used_on = coalesce(p_date, public.seal_today()), details = v_details,
           board_no = public.seal_board_no(v_details), updated_by = v_me
     where seal_no = p_seal;
  end if;
end $$;

drop function if exists public.seal_record_task(integer,text,date,text,uuid);
drop function if exists public.seal_record_task(integer,text,date,text,uuid,text,text);
create function public.seal_record_task(p_seal integer,p_status text,p_date date,p_details text,p_task uuid,
  p_seen_status text default null,p_seen_details text default null) returns void
language plpgsql security definer set search_path=public as $$
declare s public.seals;t public.tasks;begin
 if not public.has_seals() then raise exception 'not_allowed' using errcode='42501';end if;
 -- Always lock the task before its seals, the same order as task_complete_seals.
 if p_task is not null then
  select * into t from tasks where id=p_task for update;
  if not found or t.status<>'done' or p_status<>'used' then raise exception 'task_not_completed';end if;
 end if;
 select * into s from seals where seal_no=p_seal for update;
 if not found then raise exception 'unknown_seal';end if;
 if p_task is not null and s.technician_id is not null and not(s.technician_id=any(public.task_member_ids(t.assignee_id,t.assignee_ids))) then raise exception 'seal_wrong_technician';end if;
 perform public.seal_record(p_seal,p_status,p_date,p_details,p_seen_status,p_seen_details);
 -- A seal nobody was named for takes the technician of the task it finished.
 if p_task is not null and s.technician_id is null then update seals set technician_id=t.assignee_id where seal_no=p_seal;end if;
 update seals set task_id=case when p_status='used' then p_task else null end where seal_no=p_seal;
 perform set_config('m2.link_seal','yes',true);
 -- For shared tasks the office is the actor here, never a secondary technician.
 update tasks set used_seals=coalesce((select array_agg(seal_no order by seal_no) from seals where task_id=tasks.id and status='used'),'{}') where id in (s.task_id,p_task);
 perform set_config('m2.link_seal','',true);
 if p_task is null and p_status='used' then perform m2_ops.link_matching_work(p_seal,null);end if;
end $$;

revoke all on function public.seal_record(integer,text,date,text,text,text), public.seal_record_task(integer,text,date,text,uuid,text,text) from public, anon;
grant execute on function public.seal_record(integer,text,date,text,text,text), public.seal_record_task(integer,text,date,text,uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
