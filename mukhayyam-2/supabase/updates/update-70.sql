-- Update 70: finishing a task with a seal nobody was named for (in stock, or a batch without a name) works; the seal takes the task's technician. Safe to repeat.
create or replace function public.seal_record_task(p_seal integer,p_status text,p_date date,p_details text,p_task uuid) returns void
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
 perform public.seal_record(p_seal,p_status,p_date,p_details);
 -- A seal nobody was named for takes the technician of the task it finished.
 if p_task is not null and s.technician_id is null then update seals set technician_id=t.assignee_id where seal_no=p_seal;end if;
 update seals set task_id=case when p_status='used' then p_task else null end where seal_no=p_seal;
 perform set_config('m2.link_seal','yes',true);
 -- For shared tasks the office is the actor here, never a secondary technician.
 update tasks set used_seals=coalesce((select array_agg(seal_no order by seal_no) from seals where task_id=tasks.id and status='used'),'{}') where id in (s.task_id,p_task);
 perform set_config('m2.link_seal','',true);
 if p_task is null and p_status='used' then perform m2_ops.link_matching_work(p_seal,null);end if;
end $$;

create or replace function public.task_complete_seals(p_task uuid,p_seals integer[],p_notes text,p_work text,p_board text,p_operation uuid,p_time timestamptz default null,p_offline boolean default false) returns void
language plpgsql security definer set search_path=public as $$
declare t public.tasks;s public.seals;me uuid:=public.current_employee_id();office boolean:=public.is_manager() or public.has_page('tasks');members uuid[];n integer;line text;nums integer[];v_time timestamptz;
begin
 if me is null then raise exception 'not_allowed' using errcode='42501';end if;
 select * into t from tasks where id=p_task for update;
 if not found then raise exception 'not_found';end if;
 members:=public.task_member_ids(t.assignee_id,t.assignee_ids);
 if not office and (cardinality(members)<>1 or not(me=any(members))) then raise exception 'not_allowed' using errcode='42501';end if;
 select coalesce(array_agg(distinct x order by x),'{}') into nums from unnest(coalesce(p_seals,'{}')) x;
 if cardinality(nums)>50 or array_position(nums,null) is not null then raise exception 'bad_seals';end if;
 if p_operation is null then raise exception 'bad_request';end if;
 if t.status='done' then
  if exists(select 1 from task_completion_receipts where operation=p_operation and task_id=p_task and actor_id=me) then return;end if;
  raise exception 'task_closed';
 end if;
 if t.status='cancelled' or cardinality(members)=0 then raise exception 'task_closed';end if;
 line:=concat_ws(' ',case when nullif(btrim(p_board),'') is not null then 'طبلون '||btrim(p_board) end,nullif(btrim(p_work),''));
 if nullif(btrim(t.subscriber_name),'') is not null then line:=line||' ('||t.subscriber_name||')';end if;
 if cardinality(nums)>0 and nullif(btrim(p_work),'') is null then raise exception 'work_required';end if;
 for n in select unnest(nums) order by 1 loop
  select * into s from seals where seal_no=n for update;
  if not found or s.status not in ('issued','in_stock') or s.task_id is not null then raise exception 'seal_not_available:%',n;end if;
  if s.technician_id is not null and not(s.technician_id=any(members)) then raise exception 'seal_wrong_technician:%',n;end if;
 end loop;
 v_time:=public.event_time(coalesce(p_offline,false),p_time,coalesce(t.started_at,t.sent_at,t.created_at));
 -- Direct finish is available to the assigned single technician; the ordinary trigger still validates his steps.
 if not office and t.status in ('new','sent','seen') then update tasks set status='in_progress',recorded_offline=coalesce(p_offline,false),device_time=v_time where id=p_task;end if;
 update tasks set status='done',completion_notes=coalesce(p_notes,''),completed_work=coalesce(p_work,''),recorded_offline=coalesce(p_offline,false),device_time=v_time where id=p_task;
 for n in select unnest(nums) loop
  update seals set status='used',used_on=(v_time at time zone 'Asia/Gaza')::date,details=line,board_no=nullif(btrim(p_board),''),task_id=p_task,technician_id=coalesce(technician_id,members[1]),updated_by=me where seal_no=n;
 end loop;
 perform set_config('m2.link_seal','yes',true);
 update tasks set used_seals=coalesce((select array_agg(seal_no order by seal_no) from seals where task_id=p_task and status='used'),'{}') where id=p_task;
 perform set_config('m2.link_seal','',true);
 insert into task_completion_receipts(operation,task_id,actor_id) values(p_operation,p_task,me);
end $$;
