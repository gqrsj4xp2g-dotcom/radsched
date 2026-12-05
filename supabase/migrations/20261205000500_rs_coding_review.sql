-- Year-specific RVU25D / RVU26D profiles, scoring revision 2. Existing scores are left untouched.
alter table public.rs_reports
  add column service_date date,
  add column score_version integer check (score_version > 0),
  add column score_state text check (score_state in ('scored', 'review'));
create index rs_reports_pending_scoring on public.rs_reports(practice_id, report_uid)
  where wrvu is null and score_version is null
    and service_date >= date '2025-01-01' and service_date < date '2027-01-01';

create or replace function public.rs_reports_reset_score_on_edit()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if new.report_text is distinct from old.report_text or new.service_date is distinct from old.service_date then
    new.wrvu := null;
    new.cpt_codes := '[]'::jsonb;
    new.score_version := null;
    new.score_state := null;
  end if;
  return new;
end $$;

-- A keyset cursor spans the whole tenant, independent of the dashboard's recent-report limit.
create function public.rs_coding_page(p_practice text, p_review boolean, p_after text, p_limit integer)
returns table(report_uid text, exam text, report_text text, wrvu numeric, cpt_codes jsonb,
              score_version integer, score_state text, service_date date)
language sql stable security invoker set search_path = pg_catalog as $$
  select r.report_uid, r.exam, r.report_text, r.wrvu, r.cpt_codes, r.score_version, r.score_state, r.service_date
  from public.rs_reports r
  where r.practice_id = p_practice
    and (public.radscheduler_same_practice_member(p_practice) or public.radscheduler_admin_aal2())
    and (not p_review or public.radscheduler_admin_same_practice(p_practice) or public.radscheduler_admin_aal2())
    and (p_after is null or r.report_uid > p_after)
    and case when p_review then
      r.service_date is null or r.service_date < date '2025-01-01' or r.service_date >= date '2027-01-01'
      or (r.wrvu is not null and r.score_version is distinct from 2) or r.score_state = 'review'
      else r.wrvu is null and r.score_version is null
        and r.service_date >= date '2025-01-01' and r.service_date < date '2027-01-01' end
  order by r.report_uid limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

-- Old clients cannot race the guarded write with a versionless score. The function
-- permits derived fields only and keeps the existing MFA requirement for admins.
revoke update (wrvu, cpt_codes) on public.rs_reports from authenticated;
create function public.rs_store_report_score(
  p_practice text, p_uid text, p_text text, p_expected_wrvu numeric, p_expected_codes jsonb,
  p_expected_version integer, p_version integer, p_wrvu numeric, p_codes jsonb, p_reviewed boolean,
  p_expected_service_date date)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
declare
  affected integer;
begin
  if p_reviewed is null or (not coalesce(public.radscheduler_admin_aal2(), false) and
    (not coalesce(public.radscheduler_non_admin_same_practice(p_practice), false)
     or (p_reviewed and not coalesce(public.radscheduler_admin_same_practice(p_practice), false)))) then
    raise exception 'Coding write unavailable' using errcode='42501';
  end if;
  if p_version is distinct from 2 or p_codes is null or jsonb_typeof(p_codes) <> 'array'
     or (p_wrvu is null) <> (jsonb_array_length(p_codes)=0) or p_wrvu < 0
     or (p_reviewed and p_wrvu is null)
     or (p_wrvu is not null and (p_expected_service_date is null
         or p_expected_service_date < date '2025-01-01' or p_expected_service_date >= date '2027-01-01')) then
    raise exception 'Invalid coding result' using errcode='22023';
  end if;
  update public.rs_reports r set wrvu=p_wrvu, cpt_codes=p_codes, score_version=p_version,
    score_state=case when p_wrvu is null then 'review' else 'scored' end
  where r.practice_id=p_practice and r.report_uid=p_uid
    and r.report_text is not distinct from p_text
    and r.service_date is not distinct from p_expected_service_date
    and r.wrvu is not distinct from p_expected_wrvu
    and r.cpt_codes is not distinct from p_expected_codes
    and r.score_version is not distinct from p_expected_version
    and ((not p_reviewed and r.wrvu is null and r.score_version is null)
         or (p_reviewed and (r.score_version is distinct from p_version or r.score_state='review')));
  get diagnostics affected = row_count;
  return affected=1;
end $$;
revoke all on function public.rs_coding_page(text,boolean,text,integer) from public, anon;
revoke all on function public.rs_store_report_score(text,text,text,numeric,jsonb,integer,integer,numeric,jsonb,boolean,date) from public, anon;
grant execute on function public.rs_coding_page(text,boolean,text,integer) to authenticated;
grant execute on function public.rs_store_report_score(text,text,text,numeric,jsonb,integer,integer,numeric,jsonb,boolean,date) to authenticated;
