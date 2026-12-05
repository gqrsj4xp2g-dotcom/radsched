begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into public.practices(id,name) values ('transfer-test','Synthetic transfers');
insert into public.radscheduler(id,data) values ('transfer-test', $state$
{ "nextId":100,"physicians":[{"id":1},{"id":2,"irGroup":"West"},{"id":3}],
  "users":[{"id":"00000000-0000-4000-8000-000000000001","physId":1},{"id":"00000000-0000-4000-8000-000000000002","physId":2}],
  "drShifts":[{"id":7,"physId":1,"date":"2026-12-11","site":"A","shift":"1st"},{"id":11,"physId":2,"date":"2026-12-12","site":"B","shift":"2nd"}],
  "irCalls":[{"id":8,"physId":1,"date":"2026-12-11","site":"A","callType":"weekend"},{"id":21,"physId":1,"date":"2026-12-15","site":"B","irGroup":"East","callType":"daily","covFrom":"10:00","covTo":"12:00"}],
  "weekendCalls":[{"id":14,"physId":1,"satDate":"2026-12-12","sunDate":"2026-12-13","covDay":"2026-12-13","covFrom":"08:00","covTo":"12:00","wshift":"swing"}],
  "irShifts":[{"id":22,"physId":1,"date":"2026-12-15","site":"B","notes":"Auto-paired with IR call"}],
  "openShifts":[{"id":34,"group":"DR","shiftType":"DR Weekend","claimedBy":null,"claims":[{"cid":41,"physId":1,"date":"2026-12-13","from":"08:00","to":"12:00","rows":[14]}]}]
}$state$);
create function pg_temp.actor(pid int,admin_role boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',format('00000000-0000-4000-8000-%s',lpad(pid::text,12,'0')),'aal','aal2',
    'app_metadata',jsonb_build_object('practiceId','transfer-test','role',case when admin_role then 'admin' else 'user' end))::text,true);
end $$;
create function pg_temp.state() returns jsonb language sql stable as $$select data::jsonb from public.radscheduler where id='transfer-test'$$;
create function pg_temp.change(path text[],val jsonb) returns void language sql as $$
  update public.radscheduler set data=jsonb_set(data::jsonb,path,val)::text where id='transfer-test'
$$;
create temp table transfer_results(label text primary key,result jsonb);
select pg_temp.actor(1);
select ok(not has_table_privilege('authenticated','public.rs_swap_requests','INSERT'),'swap creation pins authoritative snapshots through RPC');
select ok((rs_create_swap_request('transfer-test','dr',7,2,'irc',8,'wrong owner')->>'ok')='false','wrong owner on the return leg refuses submission');
select ok((rs_create_swap_request('transfer-test','dr',7,2,'ir',null,'incomplete')->>'ok')='false','an incomplete return leg refuses submission');
insert into transfer_results values('swap',rs_create_swap_request('transfer-test','dr',7,2,'dr',11,'selected daytime shift'));
select ok((select result#>>'{swap,returnAssignment,id}'='11' and result#>>'{swap,offeredAssignment,id}'='7' from transfer_results where label='swap'),'both exact IDs are persisted');
select pg_temp.actor(3,true);
select pg_temp.change('{drShifts,1,site}','"changed"');
select ok((rs_resolve_swap('transfer-test',100,'approved')->>'ok')='false','stale return leg rejects the whole swap');
select ok(pg_temp.state()#>>'{drShifts,0,physId}'='1' and pg_temp.state()#>>'{drShifts,1,physId}'='2' and
  (select status='pending' from public.rs_swap_requests where practice_id='transfer-test' and client_id=100),'no partial transfer or approval');
select pg_temp.change('{drShifts,1,site}','"B"');
select pg_temp.change('{drShifts,0,notes}','"annotation"');
select ok((rs_resolve_swap('transfer-test',100,'approved') @> '{"ok":true,"moved":1,"movedBack":1}'),'valid two-sided swap moves both legs after a note edit');
select ok(pg_temp.state()#>>'{drShifts,0,physId}'='2' and pg_temp.state()#>>'{drShifts,1,physId}'='1' and pg_temp.state()#>>'{irCalls,0,physId}'='1','same-day weekend IR call stays with original physician');
select ok((rs_resolve_swap('transfer-test',100,'approved')->>'ok')='false','repeating approval never transfers again');
insert into public.rs_swap_requests(practice_id,client_id,owner_uid,from_phys_id,to_phys_id,shift_date) values
  ('transfer-test',44,'00000000-0000-4000-8000-000000000001',1,2,'2026-12-11');
select ok((rs_resolve_swap('transfer-test',44,'approved')->>'ok')='false','older date-only request cannot transfer an inferred assignment');
select ok((rs_resolve_swap('transfer-test',44,'denied')->>'ok')='true','older pending request can be closed');

select pg_temp.actor(1);
insert into transfer_results values('listing',rs_create_shift_listing('transfer-test','wk',14,'Sunday only'));
select ok((select result#>>'{listing,assignment,date}'='2026-12-13' and result#>>'{listing,assignment,covFrom}'='08:00' from transfer_results where label='listing'),'listing advertises actual partial coverage');
select pg_temp.actor(2);
select ok((rs_request_listing_claim('transfer-test',101,'') @> '{"ok":true}'),'claimant requests the advertised shift');
select pg_temp.actor(1);
select pg_temp.change('{weekendCalls,0,physId}','3');
select ok((rs_accept_listing_claim('transfer-test',101,102)->>'ok')='false','claim does not complete when seller lost ownership');
select pg_temp.change('{weekendCalls,0,physId}','1');
select pg_temp.change('{weekendCalls,0,covDay}','"2026-12-12"');
select ok((rs_accept_listing_claim('transfer-test',101,102)->>'ok')='false','same row moved to a different coverage date refuses acceptance');
select pg_temp.change('{weekendCalls,0,covDay}','"2026-12-13"');
select pg_temp.change('{weekendCalls,0,covTo}','"11:00"');
select ok((rs_accept_listing_claim('transfer-test',101,102)->>'ok')='false','edited coverage hours refuse acceptance');
select ok(pg_temp.state()#>>'{shiftListings,0,status}'='open','failed transfers leave the listing open');
select pg_temp.change('{weekendCalls,0,covTo}','"12:00"');
select ok((rs_accept_listing_claim('transfer-test',101,102) @> '{"ok":true,"reassigned":true,"claimantPid":2,"others":[]}'),'unchanged listing transfers and returns notification recipients');
select ok(pg_temp.state()#>>'{weekendCalls,0,physId}'='2' and pg_temp.state()#>>'{openShifts,0,claims,0,physId}'='2' and pg_temp.state()#>>'{shiftListings,0,status}'='completed','coverage and subsequent right to release move together');
select ok((rs_accept_listing_claim('transfer-test',101,102)->>'ok')='false','repeated acceptance cannot transfer or notify again');
select pg_temp.actor(1);
select ok((rs_create_shift_listing('transfer-test','irc',21,'partial daily call')->>'ok')='true','partial IR call can be listed');
select pg_temp.actor(2);
select ok((rs_request_listing_claim('transfer-test',103,'')->>'ok')='true','partial daily claim recorded');
select pg_temp.actor(1);
select ok((rs_accept_listing_claim('transfer-test',103,104)->>'ok')='true','partial IR call transfers');
select ok(pg_temp.state()#>>'{irCalls,1,irGroup}'='East','claiming physician does not move the posted call to another coverage pool');
select ok(jsonb_array_length(pg_temp.state()->'irShifts')=1 and pg_temp.state()#>>'{irShifts,0,physId}'='1','partial call never transfers or creates an entire daytime assignment');
select ok((rs_offer_shift('transfer-test','dr',11,'trade')->>'ok')='true','one-sided direct offer captures exact shift');
select pg_temp.actor(2);
select pg_temp.change('{drShifts,1,site}','"C"');
select ok((rs_claim_offered_shift('transfer-test',105,2)->>'ok')='false','direct trade refuses a changed site');
select pg_temp.change('{drShifts,1,site}','"B"');
select ok((rs_claim_offered_shift('transfer-test',105,2)->>'ok')='true','matching direct offer transfers');
select * from finish();
rollback;
