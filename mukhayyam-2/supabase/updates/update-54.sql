-- Update 54: hourly generator readings. Safe to repeat.
-- Hour-by-hour generator readings. Existing period summaries still feed generation and print.
alter table public.generator_load_entries add column if not exists hourly_loads jsonb not null default '{}'::jsonb;

create or replace function public.generator_hourly_loads_for_day(p_date date)
returns table(generator_id smallint,name text,brand text,capacity_kva numeric,load_unit text,band_loads jsonb,editable boolean,hourly_loads jsonb)
language sql stable security invoker set search_path=public as $$
 select r.*,coalesce(e.hourly_loads,'{}'::jsonb)
 from public.generator_loads_for_day(p_date) r
 left join public.generator_load_entries e on e.load_date=p_date and e.generator_id=r.generator_id
$$;

create or replace function public.generator_load_patch(p_date date,p_generator smallint,p_changes jsonb,p_unit text,p_operation uuid,p_actor uuid) returns void
language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_employee_id();entry generator_load_entries%rowtype;vals jsonb;unit public.load_unit;rid uuid;k text;v jsonb;
 hours jsonb; first_hours int[]:=array[7,9,12,15,18,21,24,27]; band int; hr int; avg_load numeric; changed_bands int[]:='{}';
begin
 if me is null or me is distinct from p_actor or not(public.is_manager() or public.can_fill_distribution()) then raise exception 'not_allowed' using errcode='42501';end if;
 if p_operation is null then raise exception 'operation_required';end if;
 if exists(select 1 from m2_ops.generator_load_receipts where operation=p_operation and actor=me) then return;end if;
 perform pg_advisory_xact_lock(92407,hashtext(p_date::text));
 if exists(select 1 from m2_ops.generator_load_receipts where operation=p_operation and actor=me) then return;end if;
 perform 1 from site_reports where report_date=p_date for update;
 perform 1 from distribution_sheets where sheet_date=p_date for update;
 if p_date is null or not public.generator_load_day_editable(p_date) then raise exception 'generator_load_day_closed';end if;
 if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'invalid_load_changes';end if;
 perform 1 from generators where id=p_generator;if not found then raise exception 'generator_not_found';end if;
 select * into entry from generator_load_entries where load_date=p_date and generator_id=p_generator for update;
 select id into rid from site_reports where report_date=p_date;
 if entry.id is not null then vals:=entry.band_loads;unit:=entry.load_unit;
 else select m2_ops.generator_bands7(l.band_loads),l.load_unit into vals,unit from generator_day_logs l where l.report_id=rid and l.generator_id=p_generator;
 end if;
 vals:=coalesce(vals,m2_ops.generator_bands7(null));unit:=coalesce(unit,'A');
 if p_unit is not null then if p_unit not in ('A','kW') then raise exception 'invalid_load_unit';end if;unit:=p_unit::public.load_unit;end if;
 hours:=coalesce(entry.hourly_loads,'{}'::jsonb);
 for k,v in select key,value from jsonb_each(p_changes) loop
  if k ~ '^[0-6]$' then
   band:=k::int+1;
   if exists(select 1 from generate_series(first_hours[band],first_hours[band+1]-1) h
             where hours ? h::text or p_changes ? ('h'||h::text)) then
    raise exception 'hourly_loads_exist';
   end if;
   vals:=jsonb_set(vals,array[k],v,false);
  elsif k ~ '^h([7-9]|1[0-9]|2[0-6])$' then
   hr:=substring(k from 2)::int;
   select b into band from generate_series(1,7) b where hr>=first_hours[b] and hr<first_hours[b+1];
   if v<>'null'::jsonb then
    if jsonb_typeof(v)<>'number' then raise exception 'invalid_load_value';end if;
    if (v::text)::numeric<0 or (v::text)::numeric>(case when unit='A' then 5000 else 2000 end) then raise exception 'invalid_load_value';end if;
   end if;
   hours:=jsonb_set(hours,array[hr::text],v,true);
   if not band=any(changed_bands) then changed_bands:=array_append(changed_bands,band);end if;
  else raise exception 'invalid_load_band';
  end if;
 end loop;
 foreach band in array changed_bands loop
  select avg((hours->>h::text)::numeric) into avg_load
   from generate_series(first_hours[band],first_hours[band+1]-1) h;
  vals:=jsonb_set(vals,array[(band-1)::text],coalesce(to_jsonb(round(avg_load,6)),'null'::jsonb),false);
 end loop;
 if not m2_ops.valid_generator_loads(vals) then raise exception 'invalid_load_value';end if;
 if entry.id is null or entry.band_loads is distinct from vals or entry.load_unit is distinct from unit or entry.hourly_loads is distinct from hours then
  insert into generator_load_entries(load_date,generator_id,report_id,load_unit,band_loads,hourly_loads,updated_by,updated_at)
   values(p_date,p_generator,rid,unit,vals,hours,me,clock_timestamp())
   on conflict(load_date,generator_id) do update set report_id=excluded.report_id,load_unit=excluded.load_unit,band_loads=excluded.band_loads,hourly_loads=excluded.hourly_loads,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 end if;
 insert into m2_ops.generator_load_receipts(operation,actor) values(p_operation,me);
end $$;
revoke all on function public.generator_hourly_loads_for_day(date) from public,anon;
grant execute on function public.generator_hourly_loads_for_day(date) to authenticated;
notify pgrst,'reload schema';
