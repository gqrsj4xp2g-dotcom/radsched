const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '../../index.html'), 'utf8');
const names = [
  'parseDateLocal', 'fmtDate', 'addDays', '_daysBetween', 'isMonthLocked', '_canEditDate',
  '_canEditScheduleRows', '_physBookingsOnDate', '_wkndPlanRange', '_wkaaRange', '_drAutoRulesOk',
  'previewWkAA', 'applyWkAA', 'clearWkAA', 'clearIRCalls', 'clearWkCalls', 'clearDRShifts',
  'clearIRShifts', 'clearIRShiftsPeriod', 'applyIRShiftAA', 'applyIRAA', 'applyIRRebalance',
  '_resetDRAutoAssign', '_holBackedCallIds', '_irIsAutoShift', '_irIsPairedShift', '_irPairedLeft'
];
const source = names.map(name => {
  const start = html.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name);
  const line = html.indexOf('\n', start);
  if (html[line - 1] === '}') return html.slice(start, line);
  return html.slice(start, html.indexOf('\n}', line) + 2);
}).join('\n');

function fixture() {
  const S = {
    lockedMonths: ['2027-02'], physicians: [], drShifts: [], irShifts: [], irCalls: [],
    weekendCalls: [], openShifts: [], holidays: [], nextId: 20
  };
  const ui = {}, notices = [];
  let saves = 0;
  const context = vm.createContext({
    S, document: { getElementById: id => ui[id] || null },
    _adminOnly: () => true, _toast: msg => notices.push(msg), _updateSaveUI() {}, _afterMutation() {},
    _periodToMonths: () => ['2027-02'], _periodLabel: () => 'February', _irrMonths: () => ['2027-02'],
    getIRGroups: () => ['North'], _iraStamp: () => 'stamp', _irsaStamp: () => 'stamp',
    previewIRAA: { _last: { stamp: 'stamp' } }, previewIRShiftAA: { _stamp: 'stamp' },
    escHtml: String, confirm: () => true, _rsConfirm: async () => true, _todayLocalISO: () => '2026-12-07',
    triggerSave: () => { saves++; }, renderWkBuilder() {},
    buildCal: () => [{ date: '2027-02-03' }], _filterCellsByPeriod: x => x,
    _isHolidaySyncedCall: () => false, _irrPlan: null, _irsaPreview: [], _wkAAPlan: null,
    _drDayFte: () => 1, _wkndDayOk: () => true, _awayDays: () => new Set(),
    _wkndYearCap: () => null, _wkndYearCount: () => 0, _wkndSummerCount: () => 0,
    _physYearFraction: () => 1, natLangRulesOk: () => true, callDayRulesOk: () => true,
    tbRulesOk: () => true, _wkndIsSummer: () => false, isHolidayBlackout: () => false,
    _wkndNeedsFor: () => ({ '': { day: 1 } }), _wkndNeedCount: (n, shift) => n[shift] || 0
  });
  vm.runInContext(source, context);
  return { S, ui, context, notices, saves: () => saves };
}

test('IR apply checks the actual IR shift and every day of Friday–Monday call', () => {
  const { S, context, notices, saves } = fixture();
  context._irsaPreview = [{ date: '2027-02-03', physId: 1 }];
  context.applyIRShiftAA();
  S.iraPreview = [{ date: '2027-01-29', callType: 'weekend', physId: 1 }];
  context.applyIRAA();
  assert.equal(S.irShifts.length, 0);
  assert.equal(S.irCalls.length, 0);
  assert.equal(S.nextId, 20);
  assert.equal(saves(), 0);
  assert.equal(notices.length, 2);
  assert.ok(notices.every(msg => msg.includes('2027-02')));
  assert.ok(context._canEditScheduleRows([{ date: '2027-01-29', callType: 'daily' }]));
});

test('IR clears, DR clear and reset leave published shifts in place', async () => {
  const { S, context, notices, saves } = fixture();
  S.irCalls = [{ id: 2, date: '2027-01-29', callType: 'weekend', irGroup: 'North' }];
  S.irShifts = [{ id: 3, date: '2027-02-03', shift: '1st', irGroup: 'North' }];
  S.drShifts = [{ id: 4, date: '2027-02-03', shift: '1st', notes: 'Auto' }];
  await context.clearIRCalls('all');
  context.clearIRShifts('all');
  context.clearIRShiftsPeriod();
  context.clearDRShifts('all');
  await context._resetDRAutoAssign();
  assert.equal(S.irCalls.length + S.irShifts.length + S.drShifts.length, 3);
  assert.equal(notices.length, 5);
  assert.equal(saves(), 0);
});

test('weekend clears recheck locks after confirmation or backup, including Sunday', async () => {
  const { S, context, saves } = fixture();
  S.lockedMonths = [];
  S.weekendCalls.push({ id: 1, satDate: '2027-01-30', notes: 'Auto' });
  S.openShifts.push({ id: 2, date: '2027-01-30', shiftType: 'Weekend Call' });
  context._rsConfirm = async () => { S.lockedMonths.push('2027-01'); return true; };
  await context.clearWkCalls('all');
  assert.equal(S.weekendCalls.length, 1);
  context._wkaaRange = () => ({ from: '2027-01-01', to: '2027-12-31', label: 'year' });
  context._rsConfirm = async () => true;
  S.lockedMonths = [];
  context._snapshotBeforeBulk = async () => { S.lockedMonths.push('2027-01'); };
  await context.clearWkAA();
  assert.equal(S.weekendCalls.length, 1);
  assert.equal(S.openShifts.length, 1);
  assert.equal(saves(), 0);
  S.lockedMonths = ['2026-11'];
  assert.equal(context._canEditScheduleRows([{ date: '2026-10-31' }], true), false);
});

test('standalone weekend preview checks both dates and refuses a changed plan or a locked gap', () => {
  const { S, context, saves } = fixture();
  const sat = '2026-10-31', sun = '2026-11-01';
  S.physicians = [1, 2, 3].map(id => ({ id, drFte: 1, shiftElig: { wknd: true } }));
  S.irShifts = [{ physId: 1, date: sun }];
  S.irCalls = [{ physId: 2, date: '2026-10-30', callType: 'weekend' }];
  context._wkaaRange = () => ({ from: sat, to: sun, label: 'weekend' });
  context.previewWkAA();
  assert.deepEqual(Array.from(context._wkAAPlan.plan, a => a.physId), [3]);
  S.irShifts.push({ physId: 3, date: sun });
  context.applyWkAA();
  assert.equal(context._wkAAPlan, null);
  assert.equal(S.weekendCalls.length, 0);
  assert.equal(saves(), 0);
  context.previewWkAA();
  assert.equal(context._wkAAPlan.gaps.length, 1);
  S.lockedMonths = ['2026-11'];
  context.applyWkAA();
  assert.equal(S.openShifts.length, 0);
  S.lockedMonths = [];
  context.applyWkAA();
  assert.equal(S.openShifts.length, 1);
  assert.equal(saves(), 1);
});

test('IR rebalance protects a locked procedure, a displaced Home, and a cross-month call', async () => {
  const { S, context, ui, notices, saves } = fixture();
  const date = '2027-02-03';
  ui['irr-type'] = { value: 'shifts' };
  S.irShifts = [{ id: 7, date, physId: 10, shift: '1st', irGroup: 'North' }];
  context._irrPlan = { shifts: [{ date, physId: 11, origId: 7, origPhysId: 10, irGroup: 'North' }] };
  await context.applyIRRebalance();
  assert.equal(S.irShifts[0].physId, 10);

  S.irShifts[0].shift = 'Home';
  context._irrPlan = { type: 'day-fill', shifts: [{ date, physId: 10 }], displacedHomes: [7] };
  context._irrDayFillMatch = () => ({ add: [], reuse: [], drop: new Set() });
  await context.applyIRRebalance();
  assert.equal(S.irShifts[0].shift, 'Home');

  ui['irr-type'].value = 'weekend';
  context._irrPlan = { weekend: [{ callType: 'weekend', date: '2027-01-29', irGroup: 'North' }] };
  await context.applyIRRebalance();
  assert.equal(S.irCalls.length, 0);
  assert.equal(notices.length, 3);
  assert.equal(saves(), 0);
});

test('filtered clear can change an unlocked month alongside locked shifts', () => {
  const { S, context, ui, saves } = fixture();
  S.irShifts = [
    { id: 3, date: '2027-02-03', shift: '1st', irGroup: 'North' },
    { id: 4, date: '2027-03-03', shift: '1st', irGroup: 'North' }
  ];
  ui['irsa-mo'] = { value: '2027-03' };
  context.clearIRShifts('month');
  assert.deepEqual(S.irShifts.map(s => s.id), [3]);
  assert.equal(saves(), 1);
});

test('a weekend market post claimed while the clear dialog is open survives', async () => {
  const { S, context } = fixture();
  const row = { id: 8, date: '2027-03-06', shiftType: 'Weekend Call' };
  S.openShifts = [row];
  context._wkaaRange = () => ({ from: '2027-03-01', to: '2027-03-31', label: 'March' });
  context._rsConfirm = async () => { row.claimedBy = 1; return true; };
  await context.clearWkAA();
  assert.equal(S.openShifts[0], row);
});
