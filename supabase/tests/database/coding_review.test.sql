begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into public.rs_reports(practice_id,report_uid,report_text,wrvu) values
  ('coding-a','a','synthetic one',null),('coding-a','b','synthetic two',null),
  ('coding-a','c','synthetic legacy',2),('coding-b','z','synthetic elsewhere',null);
set local role authenticated;
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal1","app_metadata":{"role":"user","practiceId":"coding-a"}}';
select is((select report_uid from rs_coding_page('coding-a',false,null,1)),'a','first pending score');
select is((select report_uid from rs_coding_page('coding-a',false,'a',1)),'b','stable keyset continuation');
select is((select count(*) from rs_coding_page('coding-b',false,null,100)),0::bigint,'queue stays in tenant');
select is((select count(*) from rs_coding_page('coding-a',true,null,100)),0::bigint,'review requires administrator');
select ok(not has_column_privilege('authenticated','public.rs_reports','wrvu','UPDATE'),'legacy client cannot overwrite confirmed score');
select ok(not rs_store_report_score('coding-a','a','stale text',null,'[]',null,1,1,'[{"code":"example"}]',false),'stale text compare');
select ok(rs_store_report_score('coding-a','a','synthetic one',null,'[]',null,1,0,'[{"code":"99153","wrvu":0}]',false),'documented zero-work code is scoreable');
select ok(not rs_store_report_score('coding-a','a','synthetic one',null,'[]',null,1,2,'[{"code":"example"}]',false),'concurrent losing write cannot change previous result');
select ok(rs_store_report_score('coding-a','b','synthetic two',null,'[]',null,1,null,'[]',false),'unknown code goes to review');
select is((select count(*) from rs_coding_page('coding-a',false,null,20)),0::bigint,'processed and review rows clear the pending queue');
select throws_ok($$select rs_store_report_score('coding-a','c','synthetic legacy',2,'[]',null,1,1,'[{"code":"example"}]',true)$$,'42501','Coding write unavailable','ordinary member cannot reprice legacy scores');
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal2","app_metadata":{"role":"admin","practiceId":"coding-a"}}';
select is((select count(*) from rs_coding_page('coding-a',true,null,100)),2::bigint,'manual review includes unresolved and historical rows');
select is((select wrvu from rs_reports where practice_id='coding-a' and report_uid='c'),2::numeric,'listing for review preserves the prior score');
select ok(rs_store_report_score('coding-a','c','synthetic legacy',2,'[]',null,1,1,'[{"code":"example"}]',true),'reviewer applies one confirmed score');
select is((select count(*) from rs_coding_page('coding-a',true,null,100)),1::bigint,'accepted score clears historical queue');
select throws_ok($$select rs_store_report_score('coding-b','z','synthetic elsewhere',null,'[]',null,1,1,'[{"code":"example"}]',false)$$,'42501','Coding write unavailable','another tenant remains protected');
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal2","app_metadata":{"role":"superuser","practiceId":"coding-a"}}';
select is((select report_uid from rs_coding_page('coding-b',false,null,100)),'z','MFA superuser keeps the selected practice scope');
select ok(rs_store_report_score('coding-b','z','synthetic elsewhere',null,'[]',null,1,null,'[]',false),'MFA superuser may process the selected practice');
reset role;
update public.rs_reports set report_text='corrected synthetic report' where practice_id='coding-a' and report_uid='a';
select ok((select wrvu is null and score_version is null and score_state is null from rs_reports where practice_id='coding-a' and report_uid='a'),'corrected text resets the score and queue version');
select * from finish();
rollback;
