-- =====================================================================
--  نظام مخيم 2: التحديث 64 · سبب جديد في صفحة الساعات: «ساعة عطلانة»
--  يُطبَّق تلقائياً مع الرفع. تكراره لا يضر.
-- =====================================================================
alter table public.watch_intakes drop constraint if exists watch_intakes_purpose_check;
alter table public.watch_intakes add constraint watch_intakes_purpose_check
  check (purpose in ('check', 'new_subscription', 'replace', 'faulty', 'other'));
notify pgrst, 'reload schema';
