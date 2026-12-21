-- =====================================================================
--  نظام مخيم 2: التحديث 62 · منطقة الزبون ورقم الطبلون في صفحة الساعات (من بيانات المشتركين)
--  يُطبَّق تلقائياً مع الرفع. تكراره لا يضر.
-- =====================================================================
alter table public.watch_intakes add column if not exists customer_area text;
alter table public.watch_intakes add column if not exists board_no text;
notify pgrst, 'reload schema';
