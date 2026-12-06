-- Zone loads use seven periods (8 · 11 · 2 · 5 · 8 · 11 · 2), like the generators: accept the old six too.
alter table public.zone_day_entries drop constraint if exists zone_day_entries_band_loads_shape;
alter table public.zone_day_entries add constraint zone_day_entries_band_loads_shape
  check (band_loads is null or case when jsonb_typeof(band_loads)='array' then jsonb_array_length(band_loads) in (6,7) else false end);
notify pgrst,'reload schema';
