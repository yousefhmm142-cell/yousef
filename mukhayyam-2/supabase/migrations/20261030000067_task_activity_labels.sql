-- التحديث 66: إشعارات المهام تقول ما حصل فعلاً (جهّز / أرسل / أعطى لفني / حوّل / أنهى / ألغى / عدّل). قابل للتكرار.
create or replace function public.activity_label(p_table text,p_action text,p_old jsonb,p_new jsonb)
returns text language plpgsql immutable set search_path=public as $$
declare r jsonb:=coalesce(p_new,p_old); verb text:=case p_action when 'insert' then 'أضاف' when 'delete' then 'حذف' else 'عدّل' end;
begin return case p_table
 when 'seal_rolls' then verb||' رول أختام '||coalesce(r->>'from_no','')||'–'||coalesce(r->>'to_no','')
 when 'seal_batches' then verb||' دفعة أختام #'||coalesce(r->>'batch_no','')
 when 'seals' then case when p_action='delete' then 'حذف' when r->>'status'='used' then 'سجّل استخدام' when r->>'status'='issued' then case when p_old->>'status'='used' then 'ألغى تسجيل استخدام' else 'صرف' end when r->>'status'='in_stock' then 'أعاد للمخزن' else 'عدّل حالة' end||' الختم '||coalesce(r->>'seal_no','')||case when nullif(r->>'details','') is not null then ' · '||left(r->>'details',160) else '' end
 when 'tasks' then case
   when p_action='insert' then case when r->>'status'='new' and nullif(r->>'assignee_id','') is null and coalesce(r->'assignee_ids','[]'::jsonb) in ('[]'::jsonb,'null'::jsonb) then 'جهّز' else 'أرسل' end
   when p_action='delete' then 'حذف'
   when r->>'status'='done' and p_old->>'status' is distinct from 'done' then 'أنهى'
   when r->>'status'='cancelled' and p_old->>'status' is distinct from 'cancelled' then 'ألغى'
   when r->>'status'='in_progress' and p_old->>'status' is distinct from 'in_progress' then 'بدأ'
   when r->>'status'='seen' and p_old->>'status' is distinct from 'seen' then 'اطّلع الفني على'
   when nullif(p_old->>'assignee_id','') is null and nullif(r->>'assignee_id','') is not null and coalesce(p_old->'assignee_ids','[]'::jsonb) in ('[]'::jsonb,'null'::jsonb) then 'أعطى لفني'
   when r->>'status'='sent' and p_old->>'status'='new' then 'أرسل'
   when p_old->>'assignee_id' is distinct from r->>'assignee_id' or p_old->'assignee_ids' is distinct from r->'assignee_ids' then 'حوّل'
   when p_old->>'status'='new' and nullif(p_old->>'assignee_id','') is null and (p_old-'updated_at') is distinct from (p_new-'updated_at') then 'عدّل المجهّزة'
   when (p_old-'updated_at') = (p_new-'updated_at') then 'حدّث'
   else 'عدّل' end||' مهمة #'||coalesce(r->>'number','')||case when nullif(r->>'subscriber_name','') is not null then ' · '||left(r->>'subscriber_name',100) else '' end
 when 'attendance_punches' then case when p_action='delete' then 'حذف تسجيل حضور' when r->>'kind'='in' then 'سجّل حضور' else 'سجّل انصراف' end
 when 'leaves' then verb||' إجازة'
 when 'site_reports' then case when r->>'status'='approved' then 'اعتمد' when r->>'status'='submitted' then 'أرسل' else verb end||' تقرير التوليد · '||coalesce(r->>'report_date','')
 when 'distribution_sheets' then case when r->>'status'='approved' then 'اعتمد' when r->>'status'='submitted' then 'أرسل' else verb end||' كشف التوزيع · '||coalesce(r->>'sheet_date','')
 when 'reading_batches' then verb||' كشف قراءات · '||left(coalesce(r->>'title',''),100)
 when 'reading_rows' then 'سجّل قراءة · '||left(coalesce(r->>'subscriber',''),100)
 when 'employees' then verb||' بيانات موظف'
 when 'app_settings' then 'حدّث إعدادات المكتب'
 when 'generators' then verb||' مولد'
 when 'zones' then verb||' منطقة توزيع'
 when 'task_types' then verb||' نوع مهمة'
 when 'work_schedules' then 'عدّل مواعيد الدوام'
 else verb||' سجل' end;
end $$;
revoke all on function public.activity_label(text,text,jsonb,jsonb) from public,anon,authenticated;
