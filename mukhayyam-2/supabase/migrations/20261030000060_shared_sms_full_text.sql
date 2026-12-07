-- A shared task's SMS (from the company's credit) carries the whole order: full subscriber name, details,
-- phone and place, never a link. It may take as many messages as it needs.
create or replace function public.shared_task_sms_text(p_task uuid) returns text
language plpgsql stable set search_path=public as $$
declare t public.tasks%rowtype;head text;who text;place text;
begin
 select * into t from public.tasks where id=p_task;if not found then return null;end if;
 head:=case t.priority when 'emergency' then 'طارئ: ' when 'urgent' then 'مستعجل: ' else '' end||'مهمة مشتركة '||t.number||': '||(select name from public.task_types where id=t.task_type_id);
 who:=concat_ws(' ',nullif(btrim(coalesce(t.subscriber_name,'')),''),nullif(t.subscriber_phone,''));
 place:=concat_ws(' · ',(select name from public.zones where id=t.zone_id),nullif(btrim(t.location_text),''));
 return concat_ws(E'\n',head,nullif(btrim(coalesce(t.details,'')),''),case when who<>'' then 'المشترك: '||who end,case when place<>'' then 'المكان: '||place end);
end $$;
notify pgrst,'reload schema';
