const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('index.html','utf8');
const switchSource = source.slice(source.indexOf('let _practiceSwitchPending'),source.indexOf('/* ─── ANCHOR COMPLIANCE'));
const fixture=()=>({
  _ROW_ID:'A', _PRACTICE_ID:'A', _practiceGeneration:0, S:{drShifts:[{id:'draft'}]}, CU:{id:1}, _saveConflict:null, _isSaving:false,
  _dirtySeq:1, _hasUnsavedChanges:false, _superuserOnly:()=>true, confirm:()=>true, _isRestoring:false,
  document:{getElementById:()=>({style:{}})},_toast(){}, alert(){}, console,
});
for(const failure of ['save','destination','intervening edit']){
  test('practice switch retains the current draft after '+failure,async()=>{
    const ctx=fixture();
    ctx._hasUnsavedChanges=failure==='save';
    ctx._pushToSupabase=async()=>false;
    ctx._pullFromSupabase=async(id)=>{
      assert.equal(id,'B'); assert.equal(ctx._ROW_ID,'A');
      if(failure==='intervening edit'){ctx._dirtySeq++;return {physicians:[],sites:[]};}
      return null;
    };
    const ok=await vm.runInNewContext(switchSource+"\nswitchPractice('B','Second')",ctx);
    assert.equal(ok,false);
    assert.equal(ctx._ROW_ID,'A');
    assert.equal(ctx.S.drShifts[0].id,'draft');
  });
}

test('a newer unsolicited remote delivery cannot erase an unsaved draft or advance its baseline',()=>{
  const start=source.indexOf('function _applyRemoteData(');
  const fn=source.slice(start,source.indexOf('\n}',start)+2);
  const prior='2025-10-01T00:00:00Z', next='2025-10-01T00:01:00Z';
  const draft={id:'A draft'}, conflicts=[];
  const ctx={S:{drShifts:[draft],_remoteSavedAt:prior},_hasUnsavedChanges:true,_userEditPending:true,
    _SCHEMA_VERSION:9,_saveConflict:null,_isSaving:false,_sameInstant:(a,b)=>a===b,
    _validateRemotePayload:()=>({ok:true,problems:[]}),_onSaveConflict:(stamp,where)=>conflicts.push({stamp,where}),
    remote:{drShifts:[{id:'B committed'}],_dbSavedAt:next}};
  assert.equal(vm.runInNewContext(fn+'\n_applyRemoteData(remote)',ctx),false);
  assert.equal(ctx.S.drShifts[0],draft); assert.equal(ctx.S._remoteSavedAt,prior);
  assert.deepEqual(conflicts,[{stamp:next,where:'remote-update'}]);
});

function savingFixture(){
  let ack;
  const callbacks=[];
  const ctx=Object.assign(fixture(),{
    _saveAttemptId:0,_hasUnsavedChanges:true,_isSaving:false,_followUpRequested:false,
    _saveWatchdog:null,_saveTimeout:null,_SAVE_TIMEOUT_MS:25000,
    _TAB_ID:'writer-A',_SCHEMA_VERSION:1,_myPushStamps:[],_casStampRetried:false,
    _userEditPending:true,_consecutiveSaveFails:0,
    S:{physicians:[{}],drShifts:[{id:'A'}],_remoteSavedAt:null,_lastLocalChange:100},
    USERS:[],_buildPersistedPayload:()=>({}),_initSupabase:()=>true,_updateSaveUI(){},
    clearTimeout(){},setTimeout(fn,ms){callbacks.push({fn,ms});return callbacks.length;},
    _supabase:{rpc:()=>new Promise(resolve=>{ack=()=>resolve({data:{ok:true,saved_at:'revision-A'}});})}
  });
  const begin=source.indexOf('async function _pushToSupabase(');
  const fn=source.slice(begin,source.indexOf('\n}',begin)+2);
  const sandbox=vm.createContext(ctx);
  // Use the current serializer and transport. Without Web Crypto the v149 client uses full CAS.
  const serializer = source.slice(source.indexOf('var _serLast ='),source.indexOf('const _UNDO_MAX'));
  const patch = source.slice(source.indexOf('var _rsPatch ='),source.indexOf('try{ window.rsPatchStats'));
  vm.runInContext(serializer+'\n'+patch+'\n'+fn+'\n'+switchSource,sandbox);
  return {ctx,invoke:(statement)=>vm.runInContext(statement,sandbox),ack:()=>ack(),captureAck:()=>ack,callbacks};
}
test('a save in flight blocks switching and acknowledges only the revision sent',async()=>{
  const {ctx,invoke,ack,callbacks}=savingFixture();
  const first=invoke('_pushToSupabase()');
  assert.equal(ctx._isSaving,true); assert.equal(ctx._hasUnsavedChanges,true);
  assert.equal(await invoke("switchPractice('B','B')"),false);
  ctx._dirtySeq++; ctx.S._lastLocalChange=200;
  ack(); assert.equal(await first,true);
  assert.equal(ctx._hasUnsavedChanges,true); assert.equal(ctx.S._lastLocalChange,200);
  assert.equal(ctx._ROW_ID,'A');
  assert.ok(callbacks.some(x=>x.ms===250));
  const second=invoke('_pushToSupabase()'); ack(); assert.equal(await second,true);
  assert.equal(ctx._hasUnsavedChanges,false);
});
test('an unconfigured save retains the draft and an expired request cannot clear a newer save lock',async()=>{
  const {ctx,invoke,ack,captureAck,callbacks}=savingFixture();
  ctx._initSupabase=()=>false;
  assert.equal(await invoke('_pushToSupabase()'),false);
  assert.equal(ctx._hasUnsavedChanges,true);
  ctx._initSupabase=()=>true;
  const expired=invoke('_pushToSupabase()');
  const finishExpired=captureAck();
  callbacks.findLast(x=>x.ms===ctx._SAVE_TIMEOUT_MS).fn();
  // Once a server request times out, its late acknowledgement cannot mark the tab clean.
  const current=invoke('_pushToSupabase()');
  finishExpired(); assert.equal(await expired,false);
  assert.equal(ctx._isSaving,true);
  assert.equal(ctx._hasUnsavedChanges,true); assert.equal(ctx.S._remoteSavedAt,null);
  ack(); assert.equal(await current,true); assert.equal(ctx._hasUnsavedChanges,false);
});

test('a successful switch loads the staged target and clears actor-scoped state only at commit',async()=>{
  const ctx=fixture();
  const order=[];
  const dest={sites:[],physicians:[],drShifts:[{id:'B saved'}]};
  Object.assign(ctx,{
    _hasUnsavedChanges:true,USERS:[],_recentlyAddedUsers:[{id:'prior'}],_knownTabs:new Set(),_bc:null,
    _leaderHbTimer:null,_leaderCheckTimer:null,localStorage:{length:0,setItem(){}},
    _pushToSupabase:async()=>{order.push('save A');ctx._hasUnsavedChanges=false;return true;},
    _pullFromSupabase:async id=>{assert.equal(ctx._ROW_ID,'A');order.push('load '+id);return dest;},
    _stopRealtimeAndPoll(){},_clearSaveConflict(){},_fsDetach(){},_clearPrivateChat(){order.push('clear A chat');},
    _resetPracticeSession(){ctx._practiceGeneration++;}, _resetPersistedState(){}, _applyRemoteData(d){assert.equal(ctx._ROW_ID,'B');ctx.S.drShifts=d.drShifts;},
    _initLeaderElection(){},fsTryRestoreAutosave(){},renderDash(){}
  });
  assert.equal(await vm.runInNewContext(switchSource+"\nswitchPractice('B','Second')",ctx),true);
  assert.deepEqual(order,['save A','load B','clear A chat']);
  assert.equal(ctx.S.drShifts[0].id,'B saved'); assert.equal(ctx._recentlyAddedUsers.length,0);
});

function appFunction(name){
  const start=source.indexOf(`function ${name}(`);
  assert.notEqual(start,-1);
  const asyncPrefix=source.slice(start-6,start)==='async ' ? 'async ' : '';
  return asyncPrefix+source.slice(start,source.indexOf('\n}',start)+2);
}

function applyFixture(){
  const manifest=source.slice(source.indexOf('const _PERSISTED_KEYS ='),source.indexOf('// Build the persistable payload'));
  const undo=source.slice(source.indexOf('var _serLast ='),source.indexOf('// Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z'));
  const ctx=vm.createContext({...fixture(), S:{sites:[],siteSlots:{},siteSlotsSubs:{},cfg:{}}, USERS:[],
    _SCHEMA_VERSION:9, _saveAttemptId:0, _rsPatch:{}, _rsPatchNoteApplied(){}, _wrapArray(){},setTimeout(){},clearTimeout(){},_saveTimeout:null,_saveWatchdog:null,
    _validateRemotePayload:()=>({ok:true,problems:[]}),_updateSaveUI(){}, scheduled:[],
  });
  vm.runInContext([manifest,undo,appFunction('_buildPersistedPayload'),appFunction('_ssNormalizeGlobalSlots'),
    appFunction('_applyRemoteData'),appFunction('_pushToSupabase'),
    'function triggerSave(){scheduled.push({row:_ROW_ID,id:S.drShifts[0]?.id}); _undoSnapshot("edit");}',
  ].join('\n'),ctx);
  return ctx;
}

test('hospital Home staffing and subspecialties survive saves and remote deletions',()=>{
  const ctx=applyFixture();
  ctx.fromServer={_schemaVersion:9,siteSlots:{'Hospital|1|Home':2,'Hospital|1|1st':1,'At Home / Remote|1|Home':3},
    siteSlotsSubs:{'Hospital|1|Home':{Body:1}},siteSlotLabels:{'Hospital|Home|#0':'Body'}};
  assert.equal(vm.runInContext('_applyRemoteData(fromServer)',ctx),true);
  for(let week=1;week<=5;week++){
    assert.equal(ctx.S.siteSlots[`Hospital|${week}|Home`],2);
    assert.equal(ctx.S.siteSlots[`Hospital|${week}|1st`],1);
    assert.equal(ctx.S.siteSlots[`At Home / Remote|${week}|Home`],3);
    assert.equal(ctx.S.siteSlotsSubs[`Hospital|${week}|Home`].Body,1);
  }
  const saved=vm.runInContext("_buildPersistedPayload('online')",ctx);
  assert.equal(saved.siteSlotLabels['Hospital|Home|#0'],'Body');
  assert.equal(saved.siteSlots['Hospital|4|Home'],2);
  vm.runInContext('_applyRemoteData({siteSlots:{},siteSlotsSubs:{},siteSlotLabels:{}})',ctx);
  for(const k of ['siteSlots','siteSlotsSubs','siteSlotLabels']) assert.equal(Object.keys(ctx.S[k]).length,0);
});

test('switching practice clears both history rings before taking the destination baseline',async()=>{
  const ctx=applyFixture();
  Object.assign(ctx,{
    _pullFromSupabase:async()=>({physicians:[],sites:[],drShifts:[{id:'B baseline'}]}),
    _recentlyAddedUsers:[],_knownTabs:new Set(),_bc:null,_leaderHbTimer:null,_leaderCheckTimer:null,
    localStorage:{length:0,setItem(){}},_stopRealtimeAndPoll(){},_fsDetach(){},_clearPrivateChat(){},
    _clearSaveConflict(){},_resetPersistedState(){},_initLeaderElection(){},fsTryRestoreAutosave(){},renderDash(){},
  });
  vm.runInContext(switchSource,ctx);
  vm.runInContext(`_applyRemoteData({drShifts:[{id:'A start'}]}); S.drShifts=[{id:'A edited'}];
    _undoSnapshot('edit'); undoLastEdit();`,ctx);
  assert.equal(vm.runInContext('_redoStack.length',ctx),1);
  assert.equal(await vm.runInContext("switchPractice('B','Second')",ctx),true);
  assert.equal(vm.runInContext('[_undoStack.length,_redoStack.length].join(",")',ctx),'1,0');
  ctx.scheduled.length=0;
  vm.runInContext('undoLastEdit();undoLastEdit();redoLastEdit()',ctx);
  assert.equal(ctx.S.drShifts[0].id,'B baseline');
  assert.ok(ctx.scheduled.every(s=>s.row==='B' && s.id==='B baseline'));
});

test('future schemas block blob and file writes until a new practice session loads',async()=>{
  const ctx=applyFixture();
  vm.runInContext("_applyRemoteData({_schemaVersion:10,drShifts:[{id:'visible'}],futureField:{important:true}})",ctx);
  assert.equal(ctx.S.drShifts[0].id,'visible');
  assert.equal(await vm.runInContext('_pushToSupabase()',ctx),false);
  for(const mode of ['online','file']) assert.throws(()=>vm.runInContext(`_buildPersistedPayload('${mode}')`,ctx),/Reload RadScheduler/);
  vm.runInContext("_applyRemoteData({_schemaVersion:9});",ctx);
  assert.equal(await vm.runInContext('_pushToSupabase()',ctx),false);
  vm.runInContext("_resetPracticeSession();_applyRemoteData({_schemaVersion:9,drShifts:[{id:'B row'}]})",ctx);
  assert.equal(vm.runInContext("_buildPersistedPayload('online').drShifts[0].id",ctx),'B row');
});

test('a delayed acknowledgement cannot publish the old practice in the current session',async()=>{
  const {ctx,invoke,ack}=savingFixture();
  const broadcasts=[]; ctx._bcSend=msg=>broadcasts.push(msg);
  const first=invoke('_pushToSupabase()');
  ctx._ROW_ID='B'; ctx.S._remoteSavedAt='B revision';
  ack(); assert.equal(await first,false);
  assert.equal(ctx.S._remoteSavedAt,'B revision');
  assert.equal(ctx._hasUnsavedChanges,true);assert.equal(broadcasts.length,0);
});

test('a pull spanning two practice switches cannot reappear on return to the original practice',async()=>{
  let finish;
  const ctx=vm.createContext({...fixture(),_initSupabase:()=>true,_TABLE:'radscheduler',
    _supabase:{from(){return this;},select(){return this;},eq(){return this;},single(){return new Promise(r=>{finish=r;});}},
  });
  const pull=vm.runInContext(appFunction('_pullFromSupabase')+'\n_pullFromSupabase()',ctx);
  ctx._practiceGeneration+=2;
  finish({data:{data:'{"drShifts":["obsolete"]}',saved_at:'old'}});
  assert.equal(await pull,null);
});

test('patch CAS, checksum fallback, and a missing RPC retain the full save content',async()=>{
  const {webcrypto}=require('node:crypto');
  const {patchPortFactory,PATCH_MISSING}=require('../e2e/patch-port');
  const port=patchPortFactory();
  for(const outcome of ['patch','mismatch','missing']){
    const {ctx,invoke}=savingFixture();
    const base={drShifts:Array.from({length:100},(_,id)=>({id,notes:'unchanged'})),savedAt:'2026-01-01T00:00:00Z'};
    const changed=structuredClone(base); changed.drShifts[73].notes='edited';
    const names=[];
    Object.assign(ctx,{base,changed,crypto:webcrypto,TextEncoder,_sameInstant:(a,b)=>a===b,_syncNote(){}});
    ctx._supabase.rpc=async(name,args)=>{
      names.push(name);assert.equal(args.p_practice,'A');assert.equal(args.p_expected_saved_at,base.savedAt);
      if(name==='rs_patch_practice_cas'){
        if(outcome==='missing')return PATCH_MISSING;
        if(outcome==='mismatch')return {data:{ok:false,mismatch:true}};
        const stored=port.rebuild(JSON.stringify(base),args.p_patch);
        assert.equal(stored.text,JSON.stringify(changed));
        assert.equal(await port.sha256(stored.text),args.p_expected_sha256);
      } else assert.equal(args.p_data,JSON.stringify(changed));
      return {data:{ok:true,saved_at:base.savedAt}};
    };
    invoke("_rsPatchConfirmed('A',base.savedAt,_rsSerializePayload(base))");
    const save=()=>invoke("_rsSaveRow('A',_rsSerializePayload(changed),base.savedAt,()=>true)");
    assert.equal((await save()).data.ok,true);
    assert.deepEqual(names,outcome==='patch'?['rs_patch_practice_cas']:['rs_patch_practice_cas','rs_save_practice_cas']);
    if(outcome==='missing'){await save();assert.equal(names.at(-1),'rs_save_practice_cas');}
  }
});

test('physician-side mutations refresh cached views and accept committed notes without queuing a blob save',()=>{
  const ctx=applyFixture();
  Object.assign(ctx,{CU:{id:2,role:'physician'},_dirtySeq:4,_hasUnsavedChanges:false,
    _isAdminOrSU:()=>false,invalidations:0,_markDateIdxDirty:()=>ctx.invalidations++});
  vm.runInContext(appFunction('triggerSave')+'\ntriggerSave()',ctx);
  assert.equal(ctx.invalidations,1);
  assert.equal(ctx._dirtySeq,4);
  assert.equal(ctx._hasUnsavedChanges,false);
  // A stale automatic dirty marker from boot is not an uploadable physician draft.
  ctx._hasUnsavedChanges=true;
  assert.equal(vm.runInContext("_applyRemoteData({cellNotes:{'2027-01-01':'committed'},savedAt:'2026-12-05T12:00:00Z'})",ctx),true);
  assert.equal(ctx.S.cellNotes['2027-01-01'],'committed');
});
