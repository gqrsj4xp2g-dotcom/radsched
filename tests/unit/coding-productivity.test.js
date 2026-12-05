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
    _RS_SCORE_VERSION:1,_RVU_WRVU:null,_rsScoreCursor:null,_rsScoring:false,_RS_REPORTS:rows,
    _rsPracticeId:()=>'practice-a',_rsReadScope:()=>'user-a',_initAuthClient:()=>({rpc}),
    _wrvuInvalidateSummary:()=>{ctx.invalidations++;},_rsRerenderActive:()=>{},invalidations:0});
  for(const marker of ['window.RVU_REFERENCE =','window.codingScore = function']){
    vm.runInContext(scripts.find(s=>s.includes(marker)),ctx);
  }
  for(const name of ['_rvuWrvuMap','_reportWrvu','_rsSaveCoding','_rsScoreUnscored']){
    vm.runInContext(implementation(name),ctx);
  }
  return ctx;
}
test('unresolved and missing work values remain unscored, a known 0 stays numeric',()=>{
  const c=create();
  assert.equal(c._reportWrvu('EXAM: CT head.').wrvu,null);
  assert.equal(c._reportWrvu('EXAM: CT abdomen and pelvis with oral contrast only. No IV contrast.').wrvu,1.74);
  assert.equal(c._reportWrvu('PROCEDURE: ultrasound-guided paracentesis.').wrvu,2);
  assert.equal(c.window.codingScore('EXAM: CT head without IV contrast').reimbursement.fee_release,'RVU25D');
  c.window.codingScore=()=>({lines:[{code:'99153'}]});
  assert.equal(c._reportWrvu('test').wrvu,0);
  c.window.codingScore=()=>({lines:[{code:'unknown'}]});
  assert.equal(c._reportWrvu('test').wrvu,null);
});
for(const mode of ['ok','stale','network','error']){
  test('score writes require confirmed commit: '+mode,async()=>{
    const row={report_uid:'fixture',wrvu:null,cpt_codes:[],score_version:null,report_text:'EXAM: CT head without IV contrast'};
    const cache={...row}; let writes=0;
    const c=create(async (name,args)=>{
      if(name==='rs_coding_page') return {data:[row]};
      assert.equal(args.p_reviewed,false);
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
