-- A listing or swap transfers only the assignment that both parties saw.
-- Keep pending legacy records available for cancellation/denial. They lack
-- a retrievable snapshot of the original coverage and cannot be safely approved.
alter table public.rs_swap_requests
  add column offered_assignment jsonb,
  add column return_assignment jsonb;
-- All browser submissions already use rs_create_swap_request. Only that RPC
-- may pin the submitting physician and construct the authoritative snapshots.
revoke insert on public.rs_swap_requests from public, anon, authenticated;

-- Scope the identity to scheduling fields. Benign note edits and a change in
-- array order should not invalidate an offer. Reject duplicate IDs in a
-- collection (historic imports); an ID in a different collection is unrelated.
create function public.rs_transfer_slot(p_blob jsonb, p_kind text, p_id bigint)
returns table (collection text, row_index integer, assignment jsonb, snapshot jsonb)
language sql immutable strict security invoker set search_path = '' as $$
  with kind as (
    select case p_kind when 'dr' then 'drShifts' when 'ir' then 'irShifts'
           when 'irc' then 'irCalls' when 'wk' then 'weekendCalls' end as name
  ), matches as (
    select name, (ordinality-1)::int as idx, value as r, count(*) over () as matches
    from kind, jsonb_array_elements(p_blob->name) with ordinality
    where value->>'id' = p_id::text
  )
  select name, idx, r, jsonb_strip_nulls(jsonb_build_object(
    'kind',p_kind,'id',p_id,'physId',r->'physId',
    'date',coalesce(nullif(r->>'covDay',''),nullif(r->>'date',''),r->>'satDate'),
    'satDate',r->>'satDate','sunDate',r->>'sunDate','covDay',r->>'covDay',
    'site',coalesce(r->>'site',''),'sub',coalesce(r->>'sub',''),
    'shift',case p_kind when 'irc' then 'IR Call' when 'wk' then 'Weekend Call'
            when 'ir' then coalesce(nullif(r->>'shift',''),'1st') else r->>'shift' end,
    'slotLabel',nullif(r->>'slotLabel',''),'irGroup',nullif(r->>'irGroup',''),
    'callType',case when p_kind='irc' then coalesce(nullif(r->>'callType',''),'daily') end,
    'wshift',case when p_kind='wk' then coalesce(nullif(r->>'wshift',''),'day') end,
    'ctype',nullif(r->>'ctype',''),'covFrom',nullif(r->>'covFrom',''),'covTo',nullif(r->>'covTo',''),
    'startTime',nullif(r->>'startTime',''),'endTime',nullif(r->>'endTime','')
  ))
  from matches where matches=1
    and coalesce(nullif(r->>'covDay',''),nullif(r->>'date',''),nullif(r->>'satDate','')) is not null
    -- A multi-row open-shift claim (for example a call with a guaranteed day
    -- shift) can only be released as a unit by its original open-shift flow.
    and not exists (select 1 from jsonb_array_elements(p_blob->'openShifts') o,
                      jsonb_array_elements(o->'claims') c
                    where ((p_kind in ('irc','ir') and o->>'group'='IR')
                        or (p_kind='wk' and coalesce(o->>'group','DR')='DR' and o->>'shiftType' like '%Weekend%')
                        or (p_kind='dr' and coalesce(o->>'group','DR')='DR' and coalesce(o->>'shiftType','') not like '%Weekend%'))
                      and c->>'physId'=r->>'physId' and c->'rows' @> jsonb_build_array(p_id)
                      and jsonb_array_length(c->'rows')>1)
    and not (p_kind='irc' and coalesce(r->>'notes','') like '%(Holiday)%')
$$;
revoke all on function public.rs_transfer_slot(jsonb,text,bigint) from public, anon, authenticated;

-- A later release in Open Shifts follows its claim's rows, so transfer ownership
-- of the matching claim as well. Whole-weekend claims can reference one roster
-- row twice, once per day. Other claims on the same posting retain their owner.
create function public.rs_transfer_open_claim(p_blob jsonb,p_kind text,p_id bigint,p_owner int,p_destination int)
returns jsonb language plpgsql immutable strict security invoker set search_path='' as $$
declare v_open record; v_claims jsonb; v_latest jsonb;
begin
  for v_open in select value, (ordinality-1)::int as idx
    from jsonb_array_elements(p_blob->'openShifts') with ordinality
    where ((p_kind in ('irc','ir') and value->>'group'='IR')
        or (p_kind='wk' and coalesce(value->>'group','DR')='DR' and value->>'shiftType' like '%Weekend%')
        or (p_kind='dr' and coalesce(value->>'group','DR')='DR' and coalesce(value->>'shiftType','') not like '%Weekend%'))
      and exists (select from jsonb_array_elements(value->'claims') c where c->>'physId'=p_owner::text and c->'rows'=jsonb_build_array(p_id))
  loop
    select jsonb_agg(case when c->>'physId'=p_owner::text and c->'rows'=jsonb_build_array(p_id)
                          then c||jsonb_build_object('physId',p_destination) else c end order by ord)
      into v_claims from jsonb_array_elements(v_open.value->'claims') with ordinality t(c,ord);
    p_blob := jsonb_set(p_blob,array['openShifts',v_open.idx::text,'claims'],v_claims);
    if v_open.value->>'claimedBy' is not null then
      select c->'physId' into v_latest from jsonb_array_elements(v_claims) with ordinality t(c,ord)
        where c->>'from' is null order by c->>'at' desc,ord desc limit 1;
      p_blob := jsonb_set(p_blob,array['openShifts',v_open.idx::text,'claimedBy'],coalesce(v_latest,'null'::jsonb));
    end if;
  end loop;
  return p_blob;
end $$;
revoke all on function public.rs_transfer_open_claim(jsonb,text,bigint,int,int) from public, anon, authenticated;

create or replace function public.rs_create_swap_request(
    p_practice text, p_kind text, p_shift_id bigint, p_to_phys_id integer,
    p_their_kind text, p_their_shift_id bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public,pg_temp as $$
declare
  v_blob jsonb; v_uid uuid := auth.uid(); v_pid integer; v_id bigint;
  v_offer jsonb; v_return jsonb; v_swap jsonb; v_label text;
  v_now text := to_char(clock_timestamp() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if v_uid is null then return jsonb_build_object('ok',false,'error','not authenticated'); end if;
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  select (u->>'physId')::int into v_pid from jsonb_array_elements(v_blob->'users') u
    where u->>'id'=v_uid::text and u->>'physId' ~ '^[0-9]{1,9}$' limit 1;
  if v_pid is null then return jsonb_build_object('ok',false,'error','your account is not linked to a physician'); end if;
  if p_to_phys_id=v_pid or not exists(select 1 from jsonb_array_elements(v_blob->'physicians') p where p->>'id'=p_to_phys_id::text) then
    return jsonb_build_object('ok',false,'error','choose another physician from this practice'); end if;
  select snapshot into v_offer from public.rs_transfer_slot(v_blob,p_kind,p_shift_id);
  if v_offer is null or v_offer->>'physId' is distinct from v_pid::text then
    return jsonb_build_object('ok',false,'error','the offered assignment is unavailable or no longer yours'); end if;
  if p_their_kind is not null or p_their_shift_id is not null then
    select snapshot into v_return from public.rs_transfer_slot(v_blob,p_their_kind,p_their_shift_id);
    if v_return is null or v_return->>'physId' is distinct from p_to_phys_id::text then
      return jsonb_build_object('ok',false,'error','the selected return assignment is unavailable or belongs to another physician'); end if;
  end if;
  v_id := coalesce((v_blob->>'nextId')::bigint,1);
  v_label := case when p_kind='irc' then 'IR Call ('||(v_offer->>'callType')||')' else v_offer->>'shift' end;
  insert into public.rs_swap_requests
    (practice_id,client_id,owner_uid,from_phys_id,to_phys_id,shift_date,their_date,shift_type,site,reason,status,ts,offered_assignment,return_assignment)
  values (p_practice,v_id,v_uid,v_pid,p_to_phys_id,v_offer->>'date',coalesce(v_return->>'date',''),v_label,
          v_offer->>'site',left(coalesce(p_reason,''),1000),'pending',now(),v_offer,v_return)
  on conflict (practice_id,client_id) do nothing;
  if not found then return jsonb_build_object('ok',false,'error','swap ID already exists; refresh the schedule and check the next assignment ID'); end if;
  update public.radscheduler set data=(v_blob || jsonb_build_object('nextId',v_id+1,'savedAt',v_now))::text where id=p_practice;
  v_swap := jsonb_build_object('id',v_id,'fromPhysId',v_pid,'toPhysId',p_to_phys_id,'date',v_offer->>'date',
    'theirDate',coalesce(v_return->>'date',''),'shiftType',v_label,'site',v_offer->>'site','reason',left(coalesce(p_reason,''),1000),
    'status','pending','ts',v_now,'offeredAssignment',v_offer,'returnAssignment',v_return);
  return jsonb_build_object('ok',true,'swap',v_swap);
end $$;

create or replace function public.rs_resolve_swap(p_practice text,p_client_id bigint,p_status text)
returns jsonb language plpgsql security definer set search_path = public,pg_temp as $$
declare
  v_blob jsonb; v_req public.rs_swap_requests%rowtype; v_target jsonb; v_slot record;
  v_destination integer; v_owner integer; v_moves integer := 0;
  v_now text := to_char(clock_timestamp() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if p_status is null or p_status not in ('approved','denied') then return jsonb_build_object('ok',false,'error','bad status'); end if;
  if not coalesce(radscheduler_admin_same_practice(p_practice),false) then return jsonb_build_object('ok',false,'error','admin only'); end if;
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  if not found then return jsonb_build_object('ok',false,'error','practice not found'); end if;
  select * into v_req from public.rs_swap_requests where practice_id=p_practice and client_id=p_client_id for update;
  if not found then return jsonb_build_object('ok',false,'error','swap not found'); end if;
  if v_req.status <> 'pending' then return jsonb_build_object('ok',false,'error','swap already '||v_req.status); end if;
  if p_status='approved' then
    if v_req.offered_assignment is null or (nullif(v_req.their_date,'') is not null and v_req.return_assignment is null) then
      return jsonb_build_object('ok',false,'error','This older request lacks an exact assignment. Deny it and ask the requester to select the shifts again.'); end if;
    if v_req.from_phys_id is not distinct from v_req.to_phys_id or
       (select count(distinct p->>'id') from jsonb_array_elements(v_blob->'physicians') p
        where p->>'id' in (v_req.from_phys_id::text,v_req.to_phys_id::text)) <> 2 then
      return jsonb_build_object('ok',false,'error','one of the physicians is no longer available'); end if;
    foreach v_target in array array[v_req.offered_assignment,v_req.return_assignment] loop
      continue when v_target is null;
      v_owner := case when v_moves=0 then v_req.from_phys_id else v_req.to_phys_id end;
      v_destination := case when v_moves=0 then v_req.to_phys_id else v_req.from_phys_id end;
      select * into v_slot from public.rs_transfer_slot(v_blob,v_target->>'kind',(v_target->>'id')::bigint);
      if not found or v_slot.snapshot is distinct from v_target or v_target->>'physId' is distinct from v_owner::text then
        return jsonb_build_object('ok',false,'error','An assignment changed. Neither leg was transferred. Deny this request and select the current shifts.'); end if;
      -- Mutate only the local value until BOTH legs have passed validation.
      v_blob := jsonb_set(v_blob,array[v_slot.collection,v_slot.row_index::text],
        v_slot.assignment || jsonb_build_object('physId',v_destination,'notes',btrim(coalesce(v_slot.assignment->>'notes','')||' [swap-approved]')));
      v_blob := public.rs_transfer_open_claim(v_blob,v_target->>'kind',(v_target->>'id')::bigint,v_owner,v_destination);
      v_moves := v_moves+1;
    end loop;
  end if;
  update public.rs_swap_requests set status=p_status where practice_id=p_practice and client_id=p_client_id;
  update public.radscheduler set data=(v_blob || jsonb_build_object('savedAt',v_now))::text where id=p_practice;
  return jsonb_build_object('ok',true,'status',p_status,'moved',least(v_moves,1),'movedBack',greatest(v_moves-1,0));
end $$;

create or replace function public.rs_create_shift_listing(p_practice text, p_kind text, p_shift_id bigint, p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_blob jsonb; v_cp integer; v_arr text; v_shift jsonb; v_meta jsonb; v_nid bigint; v_listing jsonb;
  v_now text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  if v_blob is null then return jsonb_build_object('ok',false,'error','practice not found'); end if;
  select (u->>'physId')::int into v_cp from jsonb_array_elements(coalesce(v_blob->'users','[]'::jsonb)) u
    where (u->>'id')=(auth.uid())::text and (u->>'physId') ~ '^[0-9]{1,9}$' limit 1;
  if v_cp is null then return jsonb_build_object('ok',false,'error','not linked to a physician'); end if;
  v_arr := case p_kind when 'dr' then 'drShifts' when 'ir' then 'irShifts' when 'irc' then 'irCalls' when 'wk' then 'weekendCalls' else null end;
  if v_arr is null then return jsonb_build_object('ok',false,'error','unknown shift kind'); end if;
  select value into v_shift from jsonb_array_elements(coalesce(v_blob->v_arr,'[]'::jsonb)) value where (value->>'id')::bigint=p_shift_id limit 1;
  if v_shift is null then return jsonb_build_object('ok',false,'error','shift not found — may have been reassigned'); end if;
  if (v_shift->>'physId')::int is distinct from v_cp then return jsonb_build_object('ok',false,'error','that shift is not yours to list'); end if;
  if exists(select 1 from jsonb_array_elements(coalesce(v_blob->'shiftListings','[]'::jsonb)) l
      where l->>'status'='open' and l->'shift'->>'kind'=p_kind and (l->'shift'->>'id')::bigint=p_shift_id) then
    return jsonb_build_object('ok',false,'error','this shift is already listed for sale'); end if;
  select snapshot into v_meta from public.rs_transfer_slot(v_blob,p_kind,p_shift_id);
  if v_meta is null then return jsonb_build_object('ok',false,'error','This assignment must be managed in its original scheduling workflow.'); end if;
  v_nid := coalesce((v_blob->>'nextId')::bigint,1);
  v_listing := jsonb_build_object('id',v_nid,'sellerPhysId',v_cp,'shift',v_meta,'assignment',v_meta,'note',left(coalesce(p_note,''),500),'ts',v_now,'status','open','claims','[]'::jsonb,'acceptedClaimId',null);
  v_blob := jsonb_set(v_blob,'{shiftListings}', coalesce(v_blob->'shiftListings','[]'::jsonb) || v_listing);
  v_blob := jsonb_set(v_blob,'{nextId}', to_jsonb(v_nid+1));
  v_blob := jsonb_set(v_blob,'{savedAt}', to_jsonb(v_now));
  update public.radscheduler set data=v_blob::text where id=p_practice;
  return jsonb_build_object('ok',true,'listing',v_listing);
end $$;

CREATE OR REPLACE FUNCTION public.rs_accept_listing_claim(p_practice text, p_listing_id bigint, p_claim_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_blob jsonb; v_caller_pid integer; v_is_admin boolean;
  v_listing jsonb; v_lidx int; v_seller integer; v_status text;
  v_claim jsonb; v_claimant integer; v_cphys jsonb; v_irgroup text; v_irsiteprim text;
  v_kind text; v_shiftid bigint; v_sdate text; v_ssite text; v_sshift text;
  v_arr text; v_sidx int; v_snotes text; v_calltype text;
  v_current record; v_others jsonb; v_nextid bigint; v_resolved_site text;
  v_dr_conflict boolean; v_we_conflict boolean; v_has_ir boolean;
  v_now text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if p_practice is null or p_listing_id is null or p_claim_id is null then return jsonb_build_object('ok',false,'error','bad args'); end if;
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  if v_blob is null then return jsonb_build_object('ok',false,'error','practice not found'); end if;

  select (u->>'physId')::int into v_caller_pid
  from jsonb_array_elements(coalesce(v_blob->'users','[]'::jsonb)) u
  where (u->>'id')=(auth.uid())::text and (u->>'physId') ~ '^[0-9]{1,9}$' limit 1;
  v_is_admin := coalesce(radscheduler_admin_aal2(), false) or coalesce(radscheduler_admin_same_practice(p_practice), false);

  select value,(ordinality-1)::int into v_listing,v_lidx
  from jsonb_array_elements(coalesce(v_blob->'shiftListings','[]'::jsonb)) with ordinality
  where (value->>'id')::bigint=p_listing_id limit 1;
  if v_listing is null then return jsonb_build_object('ok',false,'error','listing not found'); end if;
  v_seller := (v_listing->>'sellerPhysId')::int;
  v_status := coalesce(v_listing->>'status','');
  if not v_is_admin and (v_caller_pid is null or v_caller_pid <> v_seller) then
    return jsonb_build_object('ok',false,'error','only the seller can accept claims on this listing'); end if;
  if v_status <> 'open' then return jsonb_build_object('ok',false,'error','this listing is no longer open'); end if;

  select value into v_claim from jsonb_array_elements(coalesce(v_listing->'claims','[]'::jsonb)) value
  where (value->>'id')::bigint=p_claim_id limit 1;
  if v_claim is null then return jsonb_build_object('ok',false,'error','claim not found'); end if;
  v_claimant := (v_claim->>'claimantPhysId')::int;

  v_kind := coalesce(v_listing->'shift'->>'kind','dr');
  v_shiftid := (v_listing->'shift'->>'id')::bigint;
  v_sdate := v_listing->'shift'->>'date';
  v_ssite := coalesce(v_listing->'shift'->>'site','');
  v_sshift := coalesce(v_listing->'shift'->>'shift','');
  select value into v_cphys from jsonb_array_elements(coalesce(v_blob->'physicians','[]'::jsonb)) value where (value->>'id')::int=v_claimant limit 1;
  v_irgroup := coalesce(v_listing->'assignment'->>'irGroup',v_cphys->>'irGroup',''); v_irsiteprim := coalesce(v_cphys->>'irSitePrim','');

  if v_cphys is null or v_claimant is not distinct from v_seller then
    return jsonb_build_object('ok',false,'error','claimant is not available'); end if;
  if v_listing->'assignment' is null then
    return jsonb_build_object('ok',false,'error','This older listing lacks the original coverage details. Cancel and relist the current shift.'); end if;
  select * into v_current from public.rs_transfer_slot(v_blob,v_kind,v_shiftid);
  if not found or v_current.snapshot is distinct from v_listing->'assignment' or v_current.snapshot->>'physId' is distinct from v_seller::text then
    return jsonb_build_object('ok',false,'error','The listed assignment changed. Cancel the listing and select the current shift.'); end if;
  v_arr := v_current.collection; v_sidx := v_current.row_index;
  v_snotes := v_current.assignment->>'notes'; v_calltype := v_current.snapshot->>'callType';
  v_blob := jsonb_set(v_blob,array[v_arr,v_sidx::text], v_current.assignment ||
    jsonb_build_object('physId',v_claimant,'notes',btrim(coalesce(v_snotes,'')||' [marketplace]')));
  v_blob := public.rs_transfer_open_claim(v_blob,v_kind,v_shiftid,v_seller,v_claimant);
  if v_kind='irc' then
    if v_calltype='daily' and v_current.snapshot->>'covFrom' is null and v_current.snapshot->>'covTo' is null
        and not exists (select from jsonb_array_elements(v_blob->'openShifts') o, jsonb_array_elements(o->'claims') c
                        where o->>'group'='IR' and c->'rows' @> jsonb_build_array(v_shiftid)) then
      -- remove seller's auto-paired IR day shift
      v_blob := jsonb_set(v_blob,'{irShifts}', coalesce((select jsonb_agg(s) from jsonb_array_elements(coalesce(v_blob->'irShifts','[]'::jsonb)) s
        where ((s->>'physId')::int=v_seller and s->>'date'=v_sdate and (s->>'notes') like 'Auto-paired with IR call%'
          and not exists (select from jsonb_array_elements(v_blob->'irCalls') c where c->>'physId'=v_seller::text and c->>'date'=v_sdate and coalesce(c->>'callType','daily')='daily')) is not true), '[]'::jsonb));
      -- add claimant's auto-pair (mirror _ensureIRShiftForCall guards)
      v_has_ir := exists(select 1 from jsonb_array_elements(coalesce(v_blob->'irShifts','[]'::jsonb)) s where (s->>'physId')::int=v_claimant and s->>'date'=v_sdate);
      v_dr_conflict := exists(select 1 from jsonb_array_elements(coalesce(v_blob->'drShifts','[]'::jsonb)) s where (s->>'physId')::int=v_claimant and s->>'date'=v_sdate and coalesce(s->>'shift','')<>'Home');
      v_we_conflict := exists(select 1 from jsonb_array_elements(coalesce(v_blob->'weekendCalls','[]'::jsonb)) w where (w->>'physId')::int=v_claimant and (w->>'satDate'=v_sdate or w->>'sunDate'=v_sdate or w->>'date'=v_sdate));
      if not v_has_ir and not v_dr_conflict and not v_we_conflict then
        v_nextid := coalesce((v_blob->>'nextId')::bigint,1);
        v_resolved_site := coalesce(nullif(v_ssite,''), nullif(v_irsiteprim,''), 'At Home / Remote');
        v_blob := jsonb_set(v_blob,'{irShifts}', coalesce(v_blob->'irShifts','[]'::jsonb) ||
          jsonb_build_object('id',v_nextid,'physId',v_claimant,'date',v_sdate,'shift','1st','site',v_resolved_site,'sub','','notes','Auto-paired with IR call (marketplace)','irGroup',v_irgroup));
        v_blob := jsonb_set(v_blob,'{nextId}', to_jsonb(v_nextid+1));
      end if;
    end if;
  end if;

  v_blob := jsonb_set(v_blob, array['shiftListings',v_lidx::text,'status'], '"completed"'::jsonb);
  v_blob := jsonb_set(v_blob, array['shiftListings',v_lidx::text,'acceptedClaimId'], to_jsonb(p_claim_id));
  v_blob := jsonb_set(v_blob, '{savedAt}', to_jsonb(v_now));
  update public.radscheduler set data=v_blob::text where id=p_practice;

  select coalesce(jsonb_agg((c->>'claimantPhysId')::int), '[]'::jsonb) into v_others
  from jsonb_array_elements(coalesce(v_listing->'claims','[]'::jsonb)) c where (c->>'id')::bigint <> p_claim_id;

  return jsonb_build_object('ok',true,'reassigned',true,'assignment',v_current.snapshot,'claimantPid',v_claimant,'sellerPid',v_seller,
    'kind',v_kind,'date',v_sdate,'site',v_ssite,'shift',v_sshift,'others',v_others);
end $function$;

create or replace function public.rs_offer_shift(p_practice text, p_kind text, p_shift_id bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_blob jsonb; v_cp integer; v_arr text; v_shift jsonb; v_nid bigint; v_offer jsonb; v_meta jsonb;
  v_now text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  if v_blob is null then return jsonb_build_object('ok',false,'error','practice not found'); end if;
  select (u->>'physId')::int into v_cp from jsonb_array_elements(coalesce(v_blob->'users','[]'::jsonb)) u
    where (u->>'id')=(auth.uid())::text and (u->>'physId') ~ '^[0-9]{1,9}$' limit 1;
  if v_cp is null then return jsonb_build_object('ok',false,'error','not linked to a physician'); end if;
  v_arr := case p_kind when 'dr' then 'drShifts' when 'ir' then 'irShifts' else null end;
  if v_arr is null then return jsonb_build_object('ok',false,'error','unknown shift kind'); end if;
  select value into v_shift from jsonb_array_elements(coalesce(v_blob->v_arr,'[]'::jsonb)) value where (value->>'id')::bigint=p_shift_id limit 1;
  if v_shift is null then return jsonb_build_object('ok',false,'error','shift not found'); end if;
  if (v_shift->>'physId')::int is distinct from v_cp then return jsonb_build_object('ok',false,'error','that shift is not yours to offer'); end if;
  if exists(select 1 from jsonb_array_elements(coalesce(v_blob->'shiftOffers','[]'::jsonb)) o
      where o->>'kind'=p_kind and (o->>'shiftId')::bigint=p_shift_id and coalesce(o->>'claimedBy','')='' and not coalesce((o->>'cancelled')::boolean,false)) then
    return jsonb_build_object('ok',false,'error','this shift is already on the marketplace'); end if;
  select snapshot into v_meta from public.rs_transfer_slot(v_blob,p_kind,p_shift_id);
  if v_meta is null then return jsonb_build_object('ok',false,'error','This assignment must be managed in its original scheduling workflow.'); end if;
  v_nid := coalesce((v_blob->>'nextId')::bigint,1);
  v_offer := jsonb_build_object('id',v_nid,'kind',p_kind,'shiftId',p_shift_id,'assignment',v_meta,'fromPhysId',v_cp,'date',v_shift->>'date',
    'shift',coalesce(v_shift->>'shift',''),'site',coalesce(v_shift->>'site',''),'sub',coalesce(v_shift->>'sub',''),
    'shiftLabel',(case when p_kind='ir' then 'IR ' else '' end)||coalesce(v_shift->>'shift',''),
    'reason',left(coalesce(p_reason,''),200),'postedAt',v_now,'claimedBy',null,'claimedAt',null,'cancelled',false);
  v_blob := jsonb_set(v_blob,'{shiftOffers}', coalesce(v_blob->'shiftOffers','[]'::jsonb) || v_offer);
  v_blob := jsonb_set(v_blob,'{nextId}', to_jsonb(v_nid+1));
  v_blob := jsonb_set(v_blob,'{savedAt}', to_jsonb(v_now));
  update public.radscheduler set data=v_blob::text where id=p_practice;
  return jsonb_build_object('ok',true,'offer',v_offer);
end $$;

create or replace function public.rs_claim_offered_shift(p_practice text, p_offer_id bigint, p_claimer_pid integer)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $$
declare
  v_blob jsonb; v_caller_pid integer; v_is_admin boolean;
  v_offer jsonb; v_current record; v_oidx int; v_kind text; v_shiftid bigint; v_from integer;
  v_arr text; v_sidx int; v_sdate text; v_snotes text; 
  v_now text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if p_practice is null or p_offer_id is null or p_claimer_pid is null then return jsonb_build_object('ok',false,'error','bad args'); end if;
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  if v_blob is null then return jsonb_build_object('ok',false,'error','practice not found'); end if;

  select (u->>'physId')::int into v_caller_pid
  from jsonb_array_elements(coalesce(v_blob->'users','[]'::jsonb)) u
  where (u->>'id')=(auth.uid())::text and (u->>'physId') ~ '^[0-9]{1,9}$' limit 1;
  v_is_admin := coalesce(radscheduler_admin_aal2(),false) or coalesce(radscheduler_admin_same_practice(p_practice),false);
  if not v_is_admin then
    if v_caller_pid is null or v_caller_pid <> p_claimer_pid then return jsonb_build_object('ok',false,'error','you can only claim a shift for yourself'); end if;
  end if;

  select value,(ordinality-1)::int into v_offer,v_oidx
  from jsonb_array_elements(coalesce(v_blob->'shiftOffers','[]'::jsonb)) with ordinality
  where (value->>'id')::bigint=p_offer_id limit 1;
  if v_offer is null then return jsonb_build_object('ok',false,'error','offer not found'); end if;
  if coalesce(v_offer->>'claimedBy','')<>'' or coalesce((v_offer->>'cancelled')::boolean,false) then
    return jsonb_build_object('ok',false,'error','that offer is no longer available'); end if;
  v_from := (v_offer->>'fromPhysId')::int;
  if p_claimer_pid = v_from then return jsonb_build_object('ok',false,'error','you cannot claim your own offer'); end if;

  v_kind := coalesce(v_offer->>'kind','dr');
  v_shiftid := (v_offer->>'shiftId')::bigint;
  if v_offer->'assignment' is null then
    return jsonb_build_object('ok',false,'error','This older offer lacks the original coverage details. Withdraw it and post the current shift.'); end if;
  if not exists(select from jsonb_array_elements(v_blob->'physicians') p where p->>'id'=p_claimer_pid::text) then
    return jsonb_build_object('ok',false,'error','claimant is not available'); end if;
  select * into v_current from public.rs_transfer_slot(v_blob,v_kind,v_shiftid);
  if not found or v_current.snapshot is distinct from v_offer->'assignment' or v_current.snapshot->>'physId' is distinct from v_from::text then
    return jsonb_build_object('ok',false,'error','The offered assignment changed. Withdraw it and post the current shift.'); end if;
  v_arr := v_current.collection; v_sidx := v_current.row_index; v_sdate := v_current.snapshot->>'date';
  v_snotes := v_current.assignment->>'notes';
  v_blob := public.rs_transfer_open_claim(v_blob,v_kind,v_shiftid,v_from,p_claimer_pid);
  v_blob := jsonb_set(v_blob, array[v_arr, v_sidx::text, 'physId'], to_jsonb(p_claimer_pid));
  v_blob := jsonb_set(v_blob, array[v_arr, v_sidx::text, 'notes'],
    to_jsonb((case when coalesce(v_snotes,'')<>'' then v_snotes||' ' else '' end)||'(traded from #'||v_from||')'));
  v_blob := jsonb_set(v_blob, array['shiftOffers',v_oidx::text,'claimedBy'], to_jsonb(p_claimer_pid));
  v_blob := jsonb_set(v_blob, array['shiftOffers',v_oidx::text,'claimedAt'], to_jsonb(v_now));
  v_blob := jsonb_set(v_blob, '{savedAt}', to_jsonb(v_now));
  update public.radscheduler set data=v_blob::text where id=p_practice;
  return jsonb_build_object('ok',true,'assignment',v_current.snapshot,'claimerPid',p_claimer_pid,'fromPid',v_from,'kind',v_kind,'date',v_sdate,'shiftId',v_shiftid);
end $$;

create or replace function public.rs_request_listing_claim(p_practice text, p_listing_id bigint, p_message text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_blob jsonb; v_cp integer; v_listing jsonb; v_lidx int; v_nid bigint; v_claim jsonb;
  v_now text := to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select data::jsonb into v_blob from public.radscheduler where id=p_practice for update;
  if v_blob is null then return jsonb_build_object('ok',false,'error','practice not found'); end if;
  select (u->>'physId')::int into v_cp from jsonb_array_elements(coalesce(v_blob->'users','[]'::jsonb)) u
    where (u->>'id')=(auth.uid())::text and (u->>'physId') ~ '^[0-9]{1,9}$' limit 1;
  if v_cp is null then return jsonb_build_object('ok',false,'error','not linked to a physician'); end if;
  select value,(ordinality-1)::int into v_listing,v_lidx from jsonb_array_elements(coalesce(v_blob->'shiftListings','[]'::jsonb)) with ordinality where (value->>'id')::bigint=p_listing_id limit 1;
  if v_listing is null then return jsonb_build_object('ok',false,'error','listing not found'); end if;
  if coalesce(v_listing->>'status','')<>'open' then return jsonb_build_object('ok',false,'error','this listing is no longer open'); end if;
  if (v_listing->>'sellerPhysId')::int = v_cp then return jsonb_build_object('ok',false,'error','you cannot claim your own listing'); end if;
  if v_listing->'assignment' is null then
    return jsonb_build_object('ok',false,'error','Ask the seller to relist this older assignment.'); end if;
  if not exists (select from public.rs_transfer_slot(v_blob,v_listing->'shift'->>'kind',(v_listing->'shift'->>'id')::bigint) s
                 where s.snapshot=v_listing->'assignment' and s.snapshot->>'physId'=v_listing->>'sellerPhysId') then
    return jsonb_build_object('ok',false,'error','The listed assignment changed. Ask the seller to relist it.'); end if;
  if exists(select 1 from jsonb_array_elements(coalesce(v_listing->'claims','[]'::jsonb)) c where (c->>'claimantPhysId')::int=v_cp) then
    return jsonb_build_object('ok',false,'error','you have already claimed this shift'); end if;
  v_nid := coalesce((v_blob->>'nextId')::bigint,1);
  v_claim := jsonb_build_object('id',v_nid,'claimantPhysId',v_cp,'message',left(coalesce(p_message,''),500),'ts',v_now);
  v_blob := jsonb_set(v_blob, array['shiftListings',v_lidx::text,'claims'], coalesce(v_listing->'claims','[]'::jsonb) || v_claim);
  v_blob := jsonb_set(v_blob,'{nextId}', to_jsonb(v_nid+1));
  v_blob := jsonb_set(v_blob,'{savedAt}', to_jsonb(v_now));
  update public.radscheduler set data=v_blob::text where id=p_practice;
  return jsonb_build_object('ok',true,'claim',v_claim,'sellerPid',(v_listing->>'sellerPhysId')::int);
end $$;
