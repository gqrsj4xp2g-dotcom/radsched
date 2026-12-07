const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
function portion(start, end) {
  const i = html.indexOf(start);
  const j = html.indexOf(end, i + start.length);
  assert.ok(i !== -1 && j > i);
  return html.slice(i, j);
}
const handlers = new vm.Script([
  portion('function _transferAssignmentLabel(', 'function renderSwaps('),
  portion('async function requestClaim(', '// Seller can pull'),
  portion('function _physShiftOptionsFor(', 'function loadMyShifts('),
  portion('async function resolveSwap(', 'function renderSettings('),
].join('\n'));

const assignment = {kind:'wk', id:7, physId:1, date:'2026-12-13', satDate:'2026-12-12', sunDate:'2026-12-13',
  covDay:'2026-12-13', covFrom:'08:00', covTo:'12:00', wshift:'swing', shift:'Weekend Call', site:'A'};
function setup({user=1, note='', response={ok:true}}={}) {
  const calls=[], notifications=[], messages=[];
  const ctx=vm.createContext({
    S:{physicians:[],shiftListings:[{id:4,status:'open',sellerPhysId:1,shift:assignment,assignment,
      claims:[{id:10,claimantPhysId:2}]}]},
    CU:{physId:user,first:'Synthetic'},_rsPracticeId:()=>'fixture',pname:String,prompt:()=>note,confirm:()=>true,
    _irTransferDayGroupWhy:()=>'',
    _initAuthClient:()=>({rpc:async (name,args)=>{calls.push({name,args});return {data:response};}}),
    _notify:(kind,result)=>notifications.push({kind,...result}),_toast:(message,kind)=>messages.push({message,kind}),
    _pullFromSupabase:async()=>null,_adminOnly:()=>true,_migLoadSwaps:async()=>{},renderSwaps(){},
    renderListingsMine(){},renderListingsMarket(){},document:{getElementById:()=>null},
  });
  handlers.runInContext(ctx);
  return {ctx,calls,notifications,messages};
}

test('cancel note never submits and an intentionally blank note does',async()=>{
  const cancel=setup({user:3,note:null});
  await cancel.ctx.requestClaim(4);
  assert.equal(cancel.calls.length,0);
  assert.equal(cancel.notifications.length,0);
  const blank=setup({user:3,note:'  '});
  await blank.ctx.requestClaim(4);
  assert.equal(blank.calls[0].args.p_message,'');
  assert.equal(blank.notifications.length,1);
});

test('failed, stale and unverified acceptances never send accepted or declined notices',async()=>{
  for(const response of [{ok:false,error:'stale'},{ok:true,reassigned:false},{ok:true,reassigned:true,claimantPid:2}]) {
    const trial=setup({response});
    await trial.ctx.acceptClaim(4,10);
    assert.equal(trial.notifications.length,0);
    assert.equal(trial.messages.some(x=>x.kind==='ok'),false);
  }
});

test('success notifies people returned by the commit with exact partial hours',async()=>{
  const trial=setup({response:{ok:true,reassigned:true,claimantPid:2,others:[9],assignment}});
  await trial.ctx.acceptClaim(4,10);
  assert.deepEqual(trial.notifications.map(n=>n.physId),[2,9]);
  assert.match(trial.notifications[0].body,/2026-12-13 · 08:00–12:00/);
  assert.equal(trial.messages.at(-1).kind,'ok');
});

test('Sunday-only weekend claim is offered only on Sunday',()=>{
  const {ctx}=setup();
  ctx.S.weekendCalls=[assignment];
  assert.equal(ctx._physShiftOptionsFor(1,'2026-12-12').length,0);
  const [option]=ctx._physShiftOptionsFor(1,'2026-12-13');
  assert.equal(option.key,'wk:7');
  assert.match(option.label,/swing · 2026-12-13 · 08:00–12:00/);
});

test('old swaps require resubmission and partial approval never sends an approval notification',async()=>{
  const insufficient=setup({response:{ok:true,status:'approved',moved:1,movedBack:0}});
  const s={id:6,status:'pending',fromPhysId:1,toPhysId:2,date:'2026-12-13',theirDate:'2026-12-14'};
  insufficient.ctx.S.swapRequests=[s];
  await insufficient.ctx.resolveSwap(6,'approved');
  assert.equal(insufficient.calls.length,0);
  Object.assign(s,{offeredAssignment:assignment, returnAssignment:{kind:'dr',id:8,physId:2,date:s.theirDate}});
  await insufficient.ctx.resolveSwap(6,'approved');
  assert.equal(insufficient.calls.length,1);
  assert.equal(insufficient.notifications.length,0);
  assert.equal(s.status,'pending');
});
