-- Update 69: a seal can be recorded (used / damaged / lost) even when it was never issued to a named technician
-- (still in stock, or its batch has no name yet). Safe to repeat.
create or replace function public.seal_record(p_seal integer, p_status text, p_date date, p_details text) returns void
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
