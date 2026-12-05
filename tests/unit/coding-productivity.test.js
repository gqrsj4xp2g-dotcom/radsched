const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const scripts = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi), m=>m[1]);
function implementation(name){
  const start=html.match(new RegExp('^(?:async )?function '+name+'\\(', 'm'))?.index;
  assert.notEqual(start,undefined,name);
  return html.slice(start,html.indexOf('\n}',start)+2);
}
function create(rpc=()=>{},rows=[]){
  const ctx=vm.createContext({window:{},document:{getElementById:()=>null},
    _RS_SCORE_VERSION:2,_rsScoreCursor:null,_rsScoring:false,_RS_REPORTS:rows,
    _rsPracticeId:()=>'practice-a',_rsReadScope:()=>'user-a',_initAuthClient:()=>({rpc}),
    _wrvuInvalidateSummary:()=>{ctx.invalidations++;},_rsRerenderActive:()=>{},invalidations:0});
  for(const marker of ['window.RVU_REFERENCE =','window.codingScore = function']){
    vm.runInContext(scripts.find(s=>s.includes(marker)),ctx);
  }
  for(const name of ['_reportWrvu','_rsSaveCoding','_rsScoreUnscored']){
    vm.runInContext(implementation(name),ctx);
  }
  return ctx;
}
test('unresolved and missing work values remain unscored, a known 0 stays numeric',()=>{
  const c=create();
  assert.equal(c._reportWrvu('EXAM: CT head.','2025-12-05').wrvu,null);
  assert.equal(c._reportWrvu('EXAM: CT abdomen and pelvis with oral contrast only. No IV contrast.','2025-12-05').wrvu,1.74);
  assert.equal(c._reportWrvu('PROCEDURE: ultrasound-guided paracentesis.','2025-12-05').wrvu,2);
  assert.equal(c.window.codingScore('EXAM: CT head without IV contrast',{year:2025}).reimbursement.fee_release,'RVU25D');
  c.window.codingScore=()=>({lines:[{code:'99153',work_rvu:0}],reimbursement:{fee_release:'RVU26D'}});
  assert.equal(c._reportWrvu('test','2026-12-05').wrvu,0);
  c.window.codingScore=()=>({lines:[{code:'unknown'}]});
  assert.equal(c._reportWrvu('test','2026-12-05').wrvu,null);
});
for(const mode of ['ok','stale','network','error']){
  test('score writes require confirmed commit: '+mode,async()=>{
    const row={report_uid:'fixture',service_date:'2026-12-05',wrvu:null,cpt_codes:[],score_version:null,report_text:'EXAM: CT head without IV contrast'};
    const cache={...row}; let writes=0;
    const c=create(async (name,args)=>{
      if(name==='rs_coding_page') return {data:[row]};
      assert.equal(args.p_reviewed,false); assert.equal(args.p_expected_service_date,'2026-12-05'); assert.equal(args.p_version,2);
      writes++;
      if(mode==='network') throw Error('mock');
      if(mode==='error') return {data:null,error:{message:'mock'}};
      return {data:mode==='ok',error:null};
    },[cache]);
    await c._rsScoreUnscored();
    assert.equal(writes,1);
    assert.equal(cache.wrvu!==null,mode==='ok');
    assert.equal(c.invalidations,mode==='ok'?1:0);
    if(mode!=='ok'){await c._rsScoreUnscored();assert.equal(writes,2);}
  });
}
test('the server queue advances past the visible recent list and wraps for retries',async()=>{
  const first=Array.from({length:100},(_,i)=>({report_uid:'report'+i,report_text:'EXAM: CT head.',wrvu:null,cpt_codes:[],score_version:null}));
  const cursors=[], rows=[];
  const c=create(async (name,args)=>{
    if(name==='rs_coding_page'){
      cursors.push(args.p_after); return {data:cursors.length===1?first:[]};
    }
    rows.push(args); return {data:true};
  });
  await c._rsScoreUnscored(); await c._rsScoreUnscored();
  assert.deepEqual(cursors,[null,'report99']);
  assert.equal(c._rsScoreCursor,null);
  assert.equal(rows.length,100);
  assert.equal(rows[0].p_wrvu,null);
  assert.equal(c._RS_REPORTS.length,0);
});

test('productivity uses the performed date even when the calculator uses a different schedule',()=>{
  const c=create();
  const exam="EXAM: CT head without IV contrast";
  assert.equal(c._reportWrvu(exam,null).wrvu,null);
  assert.equal(c._reportWrvu(exam,"2024-10-12").wrvu,null);
  assert.equal(c._reportWrvu(exam,"2026-10-12").wrvu,0.83);
  assert.equal(c._reportWrvu(exam,"2026-10-12").codes[0].fee_release,"RVU26D");
  assert.equal(c._reportWrvu(exam,"2025-10-12").codes[0].fee_release,"RVU25D");
});
