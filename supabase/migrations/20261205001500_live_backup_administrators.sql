-- A verified, unexpired JWT can outlive a membership or role change. Require
-- the live account to still hold the administrative scope in its signed claims.
create function public.rs_backup_can_manage(p_practice text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
     where u.id = (select auth.uid())
       and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
       and ((u.raw_app_meta_data->>'role' = 'superuser' and public.radscheduler_admin_aal2())
         or (u.raw_app_meta_data->>'role' in ('admin', 'superuser')
           and u.raw_app_meta_data->>'practiceId' = p_practice
           and public.radscheduler_admin_same_practice(p_practice)))
  );
$$;
revoke all on function public.rs_backup_can_manage(text) from public, anon;
grant execute on function public.rs_backup_can_manage(text) to authenticated;

alter policy radscheduler_backups_select_scoped on public.radscheduler_backups
  using (public.rs_backup_can_manage(practice_id));

create or replace function public.rs_capture_practice_backup(p_practice text, p_kind text)
returns text language plpgsql security definer set search_path = pg_catalog as $$
declare
  raw_data text;
  backup_id text;
begin
  if not public.rs_backup_can_manage(p_practice) then
    raise exception 'Practice administrator MFA required' using errcode = '42501';
  end if;
  if p_kind is null or p_kind !~ '^[a-zA-Z0-9_-]{1,80}$' then
    raise exception 'Invalid snapshot label' using errcode = '22023';
  end if;
  select data into strict raw_data from public.radscheduler where id = p_practice;
  backup_id := p_practice || '_pre-' || p_kind || '_' || gen_random_uuid();
  insert into public.radscheduler_backups(id,practice_id,data)
    values(backup_id,p_practice,public.rs_backup_payload(raw_data)::text);
  return backup_id;
end;
$$;
revoke all on function public.rs_capture_practice_backup(text,text) from public, anon;
grant execute on function public.rs_capture_practice_backup(text,text) to authenticated;
