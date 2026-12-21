-- =====================================================================
--  نظام مخيم 2: التحديث 63 · حذف سجل ساعة لمن عنده صفحة الساعات (وليس المدير فقط)
--  يُطبَّق تلقائياً مع الرفع. تكراره لا يضر.
-- =====================================================================
drop policy if exists watch_intakes_delete on public.watch_intakes;
create policy watch_intakes_delete on public.watch_intakes for delete to authenticated
  using (public.is_manager() or public.has_page('watches'));
notify pgrst, 'reload schema';
