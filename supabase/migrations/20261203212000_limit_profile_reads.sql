-- Profile visibility does not grant access to personal calendar credentials.
begin;
revoke select on public.profiles from public, anon, authenticated;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid = 'public.profiles'::regclass and attname = 'calendar_token' and not attisdropped
  ) then
    revoke select (calendar_token) on public.profiles from public, anon, authenticated;
  end if;
end;
$$;

grant select (id, display_name, role, activity_visibility) on public.profiles to authenticated;
commit;
