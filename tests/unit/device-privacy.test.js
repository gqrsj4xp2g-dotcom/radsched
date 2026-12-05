const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

const root = resolve(__dirname, '../..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const html = read('index.html');
const pacsCode = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .find(m => m[1].includes('window.__pacsLoaded'))[1];
const projection = stripTypeScriptTypes(read('edge-functions/widget-data/projection.ts')).replaceAll('export function', 'function');
const { projectWidgetData } = vm.runInNewContext(projection + '\n;({projectWidgetData})');
const date = '2026-10-01';
const fixture = () => ({
  physicians: [{id:1, first:'Fixture', last:'One', color:'#123abc', wRVUMultiplier:1.5, debulkingEligible:true, email:'OMIT'}, {id:2, last:'OMIT'}],
  drShifts: [{physId:1, date, shift:'DR A', site:'Local', sub:'Body', notes:'OMIT'}, {physId:2, date, site:'OMIT'}],
  irShifts: [{physId:1, date, shift:'B', site:'Local'}],
  vacations: [{physId:1,start:date,end:date,reason:'OMIT'},{physId:2,start:'OMIT'}],
  holidays: [{physId:1,date,name:'Office'}], irCalls:[{physId:1,date,callType:'daily'}], weekendCalls:[{physId:1,satDate:date}],
  physicianCredits:[{id:3,physId:1,hours:2,ts:date,reason:'Teaching',internal:'OMIT'}, {id:4,physId:2,reason:'OMIT'}],
  driveTimes:{'1':{Local:{mins:15,byShift:{'DR A':{outMins:4,retMins:5,address:'OMIT'},'IR B':{outMins:6,retMins:7}},daily:{notes:'OMIT'}}},'2|other':{mins:'OMIT'}},
  cfg:{driveTimeWRVUPerHour:10,creditHoursToWRVU:21,creditTargets:{weekly:4,monthly:12,other:'OMIT'},
    wRVUDefaults:{'DR A':24,'IR B':12,Holiday:8,'IR daily':6,'Weekend Call':16,other:'OMIT'},
    shiftTimes:{'DR A':{dep:'07:00',ret:'11:00',address:'OMIT'},B:{dep:'12:00',ret:'16:00'},other:'OMIT'},mapsKey:'OMIT'},
  users:[{email:'OMIT'}], chatMessages:[{text:'OMIT'}], auditLog:[{detail:'OMIT'}], extra:{v:'OMIT'}
});

test('widget projection preserves today, targets, travel and own credit history only', () => {
  const full = fixture(), view = projectWidgetData(full, 1);
  assert.equal(JSON.stringify(view).includes('OMIT'),false);
  const renderer = read('widget/src/renderer.js');
  const digest = vm.runInNewContext(renderer.match(/^function fmtDate\([^\n]*\)\{[\s\S]*?^\}/m)[0] + '\n' +
    renderer.match(/^function computeDayDigest\([^\n]*\)\{[\s\S]*?^\}/m)[0] + '\n;computeDayDigest');
  assert.deepEqual(digest(view,1,date),digest(full,1,date));
  assert.equal(view.cfg.creditTargets.weekly,4);
  assert.equal(view.cfg.creditHoursToWRVU,21);
  assert.equal(view.physicianCredits[0].reason,'Teaching');
  assert.equal(view.physicians.length,1);
  const old = {drShifts:[{physId:'1',shift:'1st',site:'Remote'}],driveTimes:{1:{Remote:36}}};
  assert.equal(projectWidgetData(old,1).driveTimes['1|Remote'].mins,18);
});

function pacsBrowser(storage) {
  const elements = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, {value:'',style:{},innerHTML:'',replaceChildren(){ this.innerHTML=''; }});
    return elements.get(id);
  };
  const context = {CU:{id:'account1'},_ROW_ID:'practice1',URL,
    document:{readyState:'loading',addEventListener(){},getElementById:el}, setTimeout:fn=>fn(), clearTimeout(){},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  context.window=context;
  vm.runInNewContext(pacsCode, context);
  context.pacsOpenConnections();
  return {context,el};
}

test('PACS upgrade clears unscoped credentials and saves only metadata for the selected account/practice', () => {
  const memory = new Map([['rs.pacs.connections',JSON.stringify([{config:{client_secret:'OLD_SECRET'}}])]]);
  const {context, el} = pacsBrowser(memory);
  assert.equal(memory.size,0);
  el('pacs-name').value='Example'; el('pacs-vendor').value='s3';
  context.pacsRenderConfig();
  assert.doesNotMatch(el('pacs-config').innerHTML,/secret_access_key|access_key_id/);
  el('pacs-cfg-bucket').value='fixture-bucket';
  el('pacs-cfg-secret_access_key').value='NEW_SECRET';
  context.pacsSaveConnection();
  const entries=[...memory.values()];
  assert.equal(entries.length,1);
  assert.match(entries[0],/fixture-bucket/);
  assert.doesNotMatch(entries[0],/NEW_SECRET|OLD_SECRET/);
  for (const [vendor,prohibited] of [['epic_fhir','client_secret'],['webhook','signature_secret']]) {
    el('pacs-vendor').value=vendor; context.pacsRenderConfig(); assert.ok(!el('pacs-config').innerHTML.includes(prohibited));
  }
  context._ROW_ID='practice2'; context.pacsOpenConnections();
  assert.doesNotMatch(el('pacs-conn-list').innerHTML,/Example/);
  context._ROW_ID='practice1'; context.CU={id:'account2'}; context.pacsOpenConnections();
  assert.doesNotMatch(el('pacs-conn-list').innerHTML,/Example/);
  context.CU={id:'account1'}; context.pacsOpenConnections();
  assert.match(el('pacs-conn-list').innerHTML,/Example/);
  el('pacs-name').value='FHIR'; el('pacs-vendor').value='epic_fhir'; el('pacs-cfg-base_url').value='https://example.test/service?token=dummy';
  context.pacsSaveConnection();
  assert.equal([...memory.values()][0],entries[0]);
  for (const id of ['dict-capd-token','pacs-ingest-token','dict-transcript','pacs-ingest-body']) el(id).value='fixture';
  context.pacsClearSession();
  for (const id of ['dict-capd-token','pacs-ingest-token','dict-transcript','pacs-ingest-body']) assert.equal(el(id).value,'');
});

test('widget handler issues locally, binds reads to the active pairing and rechecks the peer reviewer account', async () => {
  const { webcrypto } = require('node:crypto');
  const practice = fixture();
  const reviewerId = '00000000-0000-0000-0000-000000000001';
  practice.users=[{id:reviewerId,physId:1}];
  let handler, callsToReports=0;
  const service = {
    from(table){
      if(table==='rs_reports') callsToReports++;
      const result = () => {
        if(table==='radscheduler') return {data:{data:JSON.stringify(practice),saved_at:'fixture'}};
        if(table==='rs_widget_secrets') return {data:{secret:'fixture-only-signing-key'}};
        throw new Error('unexpected mock table ' + table);
      };
      return {select(){return this},eq(){return this},single:result,maybeSingle:result};
    },
    rpc(name,args) {
      assert.equal(name,'rs_save_practice_cas');
      Object.assign(practice, JSON.parse(args.p_data));
      return {data:{ok:true}};
    },
    auth:{admin:{getUserById:async() => ({data:{user:{id:reviewerId,app_metadata:{practiceId:'new-practice'}}}})}}
  };
  const issuer={auth:{getUser:async()=>({data:{user:{id:'admin',app_metadata:{role:'admin',practiceId:'fixture-practice'}}}})}};
  const context = {
    Deno:{env:{get:k=>k},serve:callback=>{handler=callback}}, createClient:(_,key)=>key==='SUPABASE_ANON_KEY'?issuer:service,
    TextEncoder,URL, Request, Response, crypto:webcrypto, btoa, atob
  };
  const handlerCode = stripTypeScriptTypes(read('edge-functions/widget-data/index.ts').replace(/^import .*;$/gm,''));
  vm.runInNewContext(projection + '\n' + handlerCode,context);
  const request = (body, token) => handler(new Request('https://unit.invalid/widget-data',{
    method:'POST', headers:token?{Authorization:'Bearer '+token}:{}, body:JSON.stringify(body)
  }));
  const issue = {action:'issue',physId:1,practiceId:'fixture-practice'};
  assert.equal((await request(issue)).status,401);
  const issued = await request(issue,'fixture.'+btoa(JSON.stringify({aal:'aal2'}))+'.fixture');
  assert.equal(issued.status,200);
  const {code}=await issued.json();
  const allowed=await request({code});
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get('cache-control'),'private, no-store');
  assert.equal(JSON.stringify(await allowed.json()).includes('OMIT'),false);
  assert.equal((await request({code,action:'peer-open',mrn:'synthetic'})).status,403);
  assert.equal(callsToReports,0);
  // A valid signed credential stops working as soon as the saved registry record changes.
  practice.widgetPairings[0].fingerprint='replaced';
  assert.equal((await request({code})).status,401);
  practice.widgetPairings=[];
  assert.equal((await request({code})).status,401);
});


test('a late ingest-token rotation cannot render under a new practice', async () => {
  let finish, scope='first';
  const fields = new Map();
  const getElementById = id => { if (!fields.has(id)) fields.set(id,{value:'',style:{}}); return fields.get(id); };
  const context = {document:{getElementById},confirm:()=>true,_adminOnly:()=>true,
    _rsReadScope:()=>scope,_rsRotateIngestToken:()=>new Promise(done=>{finish=done})};
  vm.runInNewContext(html.match(/^async function pacsRotateToken\(\)\{[\s\S]*?^\}/m)[0],context);
  const pending=context.pacsRotateToken(); scope='second'; finish('fixture');
  await pending;
  assert.equal(getElementById('pacs-ingest-token').value,'');
});
