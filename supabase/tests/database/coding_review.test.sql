begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into public.rs_reports(practice_id,report_uid,report_text,wrvu,service_date) values
  ('coding-a','a','synthetic one',null,date '2025-12-31'),('coding-a','b','synthetic two',null,date '2025-12-31'),
  ('coding-a','c','synthetic legacy',2,date '2025-12-31'),('coding-b','z','synthetic elsewhere',null,date '2025-12-31');
insert into public.rs_reports(practice_id,report_uid,report_text,service_date) values
  ('coding-a','undated','synthetic undated',null), ('coding-a','past','unsupported year',date '2024-12-31');
set local role authenticated;
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal1","app_metadata":{"role":"user","practiceId":"coding-a"}}';
select is((select service_date from rs_coding_page('coding-a',false,null,1)),date '2025-12-31','queue carries source calendar date');
select is((select report_uid from rs_coding_page('coding-a',false,null,1)),'a','first pending score');
select is((select report_uid from rs_coding_page('coding-a',false,'a',1)),'b','stable keyset continuation');
select is((select count(*) from rs_coding_page('coding-b',false,null,100)),0::bigint,'queue stays in tenant');
select is((select count(*) from rs_coding_page('coding-a',true,null,100)),0::bigint,'review requires administrator');
select ok(not has_column_privilege('authenticated','public.rs_reports','wrvu','UPDATE'),'legacy client cannot overwrite confirmed score');
select ok(not rs_store_report_score('coding-a','a','stale text',null,'[]',null,2,1,'[{"code":"example"}]',false,date '2025-12-31'),'stale text compare');
select ok(not rs_store_report_score('coding-a','a','synthetic one',null,'[]',null,2,1,'[{"code":"example"}]',false,date '2026-01-01'),'wrong source date cannot confirm a score');
select throws_ok($$select rs_store_report_score('coding-a','a','synthetic one',null,'[]',null,1,1,'[{"code":"example"}]',false,date '2025-12-31')$$,'22023','Invalid coding result','prior engine version cannot post a score');
select throws_ok($$select rs_store_report_score('coding-a','undated','synthetic undated',null,'[]',null,2,1,'[{"code":"example"}]',false,null)$$,'22023','Invalid coding result','undated report cannot receive a numeric estimate');
select throws_ok($$select rs_store_report_score('coding-a','past','unsupported year',null,'[]',null,2,1,'[{"code":"example"}]',false,date '2024-12-31')$$,'22023','Invalid coding result','unsupported service year cannot receive a numeric estimate');
select ok(rs_store_report_score('coding-a','a','synthetic one',null,'[]',null,2,0,'[{"code":"99153","wrvu":0}]',false,date '2025-12-31'),'documented zero-work code is scoreable');
select ok(not rs_store_report_score('coding-a','a','synthetic one',null,'[]',null,2,2,'[{"code":"example"}]',false,date '2025-12-31'),'concurrent losing write cannot change previous result');
select ok(rs_store_report_score('coding-a','b','synthetic two',null,'[]',null,2,null,'[]',false,date '2025-12-31'),'unknown code goes to review');
select is((select count(*) from rs_coding_page('coding-a',false,null,20)),0::bigint,'processed and review rows clear the pending queue');
select throws_ok($$select rs_store_report_score('coding-a','c','synthetic legacy',2,'[]',null,2,1,'[{"code":"example"}]',true,date '2025-12-31')$$,'42501','Coding write unavailable','ordinary member cannot reprice legacy scores');
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal2","app_metadata":{"role":"admin","practiceId":"coding-a"}}';
select is((select count(*) from rs_coding_page('coding-a',true,null,100)),4::bigint,'manual review includes undated, unsupported, unresolved and historical rows');
select is((select wrvu from rs_reports where practice_id='coding-a' and report_uid='c'),2::numeric,'listing for review preserves the prior score');
select ok(rs_store_report_score('coding-a','c','synthetic legacy',2,'[]',null,2,1,'[{"code":"example"}]',true,date '2025-12-31'),'reviewer applies one confirmed score');
select is((select count(*) from rs_coding_page('coding-a',true,null,100)),3::bigint,'accepted score clears historical queue');
select throws_ok($$select rs_store_report_score('coding-b','z','synthetic elsewhere',null,'[]',null,2,1,'[{"code":"example"}]',false,date '2025-12-31')$$,'42501','Coding write unavailable','another tenant remains protected');
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal2","app_metadata":{"role":"superuser","practiceId":"coding-a"}}';
select is((select report_uid from rs_coding_page('coding-b',false,null,100)),'z','MFA superuser keeps the selected practice scope');
select ok(rs_store_report_score('coding-b','z','synthetic elsewhere',null,'[]',null,2,null,'[]',false,date '2025-12-31'),'MFA superuser may process the selected practice');
reset role;
update public.rs_reports set report_text='corrected synthetic report' where practice_id='coding-a' and report_uid='a';
select ok((select wrvu is null and score_version is null and score_state is null from rs_reports where practice_id='coding-a' and report_uid='a'),'corrected text resets the score and queue version');
update public.rs_reports set service_date=date '2026-01-01' where practice_id='coding-a' and report_uid='c';
select ok((select wrvu is null and cpt_codes='[]'::jsonb and score_version is null and score_state is null from rs_reports where practice_id='coding-a' and report_uid='c'),'corrected service date requeues a previous-year score');
set local role authenticated;
set local "request.jwt.claims"='{"role":"authenticated","aal":"aal1","app_metadata":{"role":"user","practiceId":"coding-a"}}';
select ok(rs_store_report_score('coding-a','c','synthetic legacy',null,'[]',null,2,1,'[{"code":"example"}]',false,date '2026-01-01'),'a corrected 2026 exam accepts a confirmed revision-two result');
select * from finish();
rollback;
