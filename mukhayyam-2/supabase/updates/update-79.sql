-- =====================================================================
--  نظام مخيم 2: التحديث 79 · فحص حساب دخول لا يعمل (قراءة فقط، لا يغيّر شيئاً)
--  يطبع نعم/لا فقط، بدون أسماء أو أرقام. تكراره لا يضر.
-- =====================================================================
do $$
declare r record; n integer := 0;
begin
  for r in
    select e.is_active, e.deleted_at is not null as removed, e.role, e.tracks_attendance,
           coalesce(e.phone, '') ~ '^05[0-9]{8}$' as phone_ok,
           e.auth_user_id is not null as linked,
           u.id is not null as account,
           u.email = e.phone || '@m2.local' as matches_phone,
           coalesce(u.encrypted_password, '') <> '' as has_pin,
           (to_jsonb(u)->>'email_confirmed_at') is not null as confirmed,
           coalesce((to_jsonb(u)->>'banned_until')::timestamptz > now(), false) as banned,
           exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email') as identity,
           coalesce(a.blocked_until > now(), false) as locked,
           coalesce(a.failures, 0) as failures,
           (to_jsonb(u)->>'last_sign_in_at') is not null as signed_in_before
      from public.employees e
      left join auth.users u on u.id = e.auth_user_id
      left join m2_ops.login_attempts a on a.user_id = u.id
     where regexp_replace(translate(e.full_name, 'أإآىـ', 'اااي'), '\s+', '', 'g') ~ '^مصطف'
     order by e.created_at
  loop
    n := n + 1;
    raise notice 'login check %: active=% removed=% role=% tracked=% phone_ok=% linked=% account=% matches_phone=% has_pin=% confirmed=% banned=% identity=% locked=% failures=% signed_in_before=%',
      n, r.is_active, r.removed, r.role, r.tracks_attendance, r.phone_ok, r.linked, r.account, r.matches_phone, r.has_pin, r.confirmed, r.banned, r.identity, r.locked, r.failures, r.signed_in_before;
  end loop;
  raise notice 'login check: % records', n;
end $$;
