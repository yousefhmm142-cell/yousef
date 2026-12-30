-- Update 72: the seals open much faster. The permission was checked again for every single seal read
-- (20000 seals = 20000 checks on every look); now once per request. Who may read is unchanged. Safe to repeat.
alter policy seals_read on public.seals using ((select public.has_seals()));
alter policy seal_batches_read on public.seal_batches using ((select public.has_seals()));
alter policy seal_rolls_read on public.seal_rolls using ((select public.has_seals()));
