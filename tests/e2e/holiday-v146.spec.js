// rs-v146 — the fix stage of the review of rs-v145 (attackers' specs, kept). Each test states a rule the holiday pages keep.
// Harness: window.A1 (holiday-v144-a1-lib.js) — South 1, 2, 3 · North 11, 12, 13 · DR 300…; P.check() is the IR
// mirror against _holIRSlotPlan; P.load() is a load / an update from another device. buildLive(): the live
// practice's holiday slices (copied from holiday-v145.spec.js) plus DR physicians 300–305.
const { test, expect } = require('@playwright/test');
const { bootA1, defY, rowsY, XM27, TG27 } = require('./holiday-v144-a1-lib');

// The live practice's holiday slices (copied 2026-12-04, read-only; dbg/hol144/livesim).
const LH = 'Auto-lottery (weighted)', H = 'Imported history';
const R = (id0, name, year, dates, pid, grp, notes) => dates.map((d, i) => ({ id: id0 + i, name, year, date: d, physId: pid, group: grp, sub: '', wshift: 'day', notes }));
const ROWS = [].concat(
  R(17887, 'Christmas', 2026, ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'], 205, 'IR-South', LH),
  R(17895, 'Independence Day', 2026, ['2026-07-03', '2026-07-04', '2026-07-05'], 200, 'IR-South', LH),
  R(17901, 'Labor Day', 2026, ['2026-09-04', '2026-09-05', '2026-09-06', '2026-09-07'], 203, 'IR-South', LH),
  R(100281, 'Independence Day', 2022, ['2022-07-02', '2022-07-03', '2022-07-04'], 205, 'IR-South', H),
  R(100284, 'Labor Day', 2022, ['2022-09-03', '2022-09-04', '2022-09-05'], 26392, 'IR-North', H),
  R(100288, 'Christmas Day', 2022, ['2022-12-24', '2022-12-25', '2022-12-26'], 207, 'IR-South', H),
  R(100291, 'Memorial Day', 2023, ['2023-05-27', '2023-05-28', '2023-05-29'], 205, 'IR-South', H),
  R(100294, 'Independence Day', 2023, ['2023-07-04'], 207, 'IR-South', H),
  R(100295, 'Labor Day', 2023, ['2023-09-02', '2023-09-03', '2023-09-04'], 206, 'IR-South', H),
  R(100298, 'Thanksgiving', 2023, ['2023-11-23'], 26392, 'IR-North', H),
  R(100302, "New Year's Day", 2023, ['2024-01-01'], 206, 'IR-South', H),
  R(100303, 'Independence Day', 2024, ['2024-07-04'], 203, 'IR-South', H),
  R(100306, "New Year's Day", 2024, ['2025-01-01'], 205, 'IR-South', H),
  R(100307, 'Memorial Day', 2025, ['2025-05-24', '2025-05-25', '2025-05-26'], 205, 'IR-South', H + ' — long weekend'),
  R(100316, 'Thanksgiving', 2025, ['2025-11-27'], 201, 'IR-South', H + ' — long weekend'),
  R(100317, 'Christmas Day', 2025, ['2025-12-25'], 200, 'IR-South', H + ' — 2 nights'),
  R(100318, "New Year's Day", 2025, ['2026-01-01'], 203, 'IR-South', H + ' — 2 nights'),
  R(100319, 'Memorial Day', 2026, ['2026-05-23', '2026-05-24', '2026-05-25'], 201, 'IR-South', H + ' — weekend'),
  R(100325, 'Thanksgiving', 2026, ['2026-11-26'], 203, 'IR-South', H + ' — long weekend th-m'),
  R(100384, 'Memorial Day', 2026, ['2026-05-23', '2026-05-24', '2026-05-25'], 26389, 'IR-North', LH),
  R(100390, "New Year's Day", 2025, ['2026-01-01'], 26391, 'IR-North', LH),
  R(100393, "New Year's Eve", 2026, ['2026-12-31'], 26392, 'IR-North', LH),
  R(100396, 'Thanksgiving', 2026, ['2026-11-26'], 26388, 'IR-North', LH),
  R(100399, 'Christmas Day', 2026, ['2026-12-25', '2026-12-26', '2026-12-27'], 206, 'IR-South', LH),
  R(100405, "New Year's Eve", 2026, ['2026-12-31'], 201, 'IR-South', LH),
  R(106035, 'Christmas Day', 2027, ['2027-12-24', '2027-12-25', '2027-12-26'], 201, 'IR-South', LH),
  R(106039, 'Independence Day', 2027, ['2027-07-03', '2027-07-04', '2027-07-05'], 206, 'IR-South', LH),
  R(106043, 'Labor Day', 2027, ['2027-09-04', '2027-09-05', '2027-09-06'], 205, 'IR-South', LH),
  R(106047, 'Memorial Day', 2027, ['2027-05-29', '2027-05-30', '2027-05-31'], 200, 'IR-South', LH),
  R(106051, "New Year's Day", 2026, ['2027-01-01', '2027-01-02', '2027-01-03'], 201, 'IR-South', LH),
  R(106416, "New Year's", 2027, ['2027-12-31', '2028-01-01', '2028-01-02'], 203, 'IR-South', LH),
  R(106490, 'Thanksgiving', 2027, ['2027-11-25', '2027-11-27', '2027-11-28'], 103840, 'IR-South', LH),
);
const NS = { North: 1, South: 1 };
const DEF = (id, name, year, dates, irs) => ({ id, name, year, dates, drSlots: 1, irSlotsByGroup: irs || NS });
const DEFS = [
  DEF(97895, 'Christmas Day', 2026, ['2026-12-25', '2026-12-26', '2026-12-27']), DEF(97890, 'Independence Day', 2026, ['2026-07-03', '2026-07-04', '2026-07-05']),
  DEF(97891, 'Labor Day', 2026, ['2026-09-05', '2026-09-06', '2026-09-07']), DEF(97888, 'Memorial Day', 2026, ['2026-05-23', '2026-05-24', '2026-05-25']),
  DEF(97885, "New Year's Day", 2025, ['2026-01-01']), DEF(98634, "New Year's Eve", 2026, ['2026-12-31']), DEF(97894, 'Thanksgiving', 2026, ['2026-11-26']),
  DEF(100337, 'Christmas Day', 2027, ['2027-12-24', '2027-12-25', '2027-12-26']), DEF(100332, 'Independence Day', 2027, ['2027-07-03', '2027-07-04', '2027-07-05']),
  DEF(100333, 'Labor Day', 2027, ['2027-09-04', '2027-09-05', '2027-09-06']), DEF(100330, 'Memorial Day', 2027, ['2027-05-29', '2027-05-30', '2027-05-31']),
  DEF(100327, "New Year's Day", 2026, ['2027-01-01', '2027-01-02', '2027-01-03']), DEF(100338, 'NY', 2026, ['2026-12-31'], { North: 1, South: 1, Riverview: 1 }),
  DEF(100336, 'Thanksgiving', 2027, ['2027-11-25', '2027-11-27', '2027-11-28']), DEF(106415, "New Year's", 2027, ['2027-12-31', '2028-01-01', '2028-01-02']),
];
const C = (id, date, site, notes, physId, irGroup, callType) => ({ id, date, site, notes, physId, irGroup, callType });
const CALLS = [
  C(106420, '2026-12-24', '', 'Christmas (Holiday)', 205, 'South', 'daily'), C(106421, '2026-07-03', 'CHS', 'Independence Day (Holiday)', 200, 'South', 'weekend'),
  C(106422, '2026-09-04', 'STFS', 'Labor Day (Holiday)', 203, 'South', 'weekend'), C(106423, '2026-05-22', 'CHN', 'Memorial Day (Holiday)', 26389, 'North', 'weekend'),
  C(106424, '2026-01-01', '', "New Year's Day (Holiday)", 26391, 'North', 'daily'), C(106425, '2026-12-31', '', "New Year's Eve (Holiday)", 26392, 'North', 'daily'),
  C(106426, '2026-11-26', '', 'Thanksgiving (Holiday)', 26388, 'North', 'daily'), C(106427, '2026-12-25', 'CHS', 'Christmas Day (Holiday)', 206, 'South', 'weekend'),
  C(106428, '2026-12-31', '', "New Year's Eve (Holiday)", 201, 'South', 'daily'), C(106429, '2027-12-24', 'CHS', 'Christmas Day (Holiday)', 201, 'South', 'weekend'),
  C(106430, '2027-07-02', 'CHS', 'Independence Day (Holiday)', 206, 'South', 'weekend'), C(106431, '2027-09-03', 'STFS', 'Labor Day (Holiday)', 205, 'South', 'weekend'),
  C(106432, '2027-05-28', 'CHS', 'Memorial Day (Holiday)', 200, 'South', 'weekend'), C(106433, '2027-01-01', 'CHS', "New Year's Day (Holiday)", 201, 'South', 'weekend'),
  C(106434, '2027-12-31', 'STFS', "New Year's (Holiday)", 203, 'South', 'weekend'), C(106493, '2027-11-25', '', 'Thanksgiving (Holiday)', 103840, 'South', 'daily'),
  C(106495, '2027-11-26', 'CHS', 'Thanksgiving (Holiday)', 103840, 'South', 'weekend'),
];
const SH = (id, date, site, physId, irGroup) => ({ id, sub: '', date, site, notes: 'Auto-paired with IR call (holiday-sync)', shift: '1st', physId, irGroup });
const SHIFTS = [SH(104588, '2026-12-24', 'STFS', 205, 'South'), SH(104606, '2026-01-01', 'CHE', 26391, 'North'), SH(104608, '2026-12-31', 'CHN', 26392, 'North'),
  SH(104610, '2026-11-26', 'CHN', 26388, 'North'), SH(104615, '2026-12-31', 'CHS', 201, 'South'), SH(106494, '2027-11-25', 'CHS', 103840, 'South')];
const P = (id, role, drFte, irFte, irGroup, prim, start, pools) => ({ id, role, drFte, irFte, irGroup, irSitePrim: prim, startDate: start, irCallPools: pools || undefined });
const PHYS = [P(200, 'IR', 0, 1, 'South', 'CHS', '2025-07-05'), P(201, 'IR', 0, 1, 'South', 'CHS', '2025-07-04'), P(203, 'IR', 0, 1, 'South', 'STFS', null),
  P(205, 'IR', 0, 1, 'South', 'STFS', null), P(206, 'MIXED', 0.5, 0.5, 'South', 'CHS', null), P(207, 'MIXED', 0.5, 0.5, 'South', 'STFS', null),
  P(26386, 'IR', 0, 0.75, 'North', 'Riverview', '2024-07-08', ['Western', 'South']), P(26388, 'IR', 0, 1, 'North', 'CHN', null, ['South', 'Western']),
  P(26389, 'IR', 0, 1, 'North', 'CHN', null, ['Western', 'South']), P(26391, 'IR', 0, 1, 'North', 'CHE', '2024-04-01', ['Western', 'South']),
  P(26392, 'IR', 0, 0.5, 'North', 'CHN', null, ['South', 'Western']), P(26500, 'IR', 0, 0.2, 'South', 'CHS', '2024-12-01'),
  P(103840, 'IR', 0, 1, 'South', null, '2027-05-01'), P(106061, 'IR', 0, 1, 'North', null, null, ['Western', 'South']),
  P(106062, 'IR', 0, 1, 'North', null, null, ['Western', 'South']), P(106404, 'IR', 0, 1, 'South', null, null, ['North', 'Western']),
  P(106405, 'IR', 0, 1, 'South', null, null, ['North', 'Western'])];


// In the page: P (window.A1), defYf / rowsYf, buildLive(o) (the live slices + DR 300–305, then a load), views()
// (the banner's open pools, Unfilled Slots' holiday rows, the week grid's note), setFte() (Physicians → ✏ → Save),
// persisted(), slotTxt(), dec().
const PRELUDE = `
  const P = window.A1;
  const T = s => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const clone = x => JSON.parse(JSON.stringify(x));
  const fresh = () => { _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches(); };
  const buildLive = async (o) => {
    o = o || {};
    P.build({});
    _isRestoring = true;
    const base = { first: 'T', degree: 'MD', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [],
      callDayRules: [], siteSeqRules: [], allowedSites: [], seqRules: null, shiftElig: { s1: true, wknd: false } };
    const site = (name, irGroup) => ({ name, irGroup, irAnchors: [], irFillins: [] });
    S.sites = [site('At Home / Remote', null), site('CHN', 'North'), site('CHE', 'North'), site('CHS', 'South'), site('STFS', 'South'), site('Riverview', 'Western')];
    S.physicians = PHYS.map(p => Object.assign({}, base, p, { last: 'P' + p.id }));
    const HOSP = ['CHN', 'CHE', 'CHS', 'STFS'];
    for (let i = 0; i < 6; i++) S.physicians.push(Object.assign({}, base, { id: 300 + i, last: 'D' + (300 + i), role: 'DR', drFte: 1, irFte: 0, irGroup: null,
      drSite: HOSP[i % 4], allowedSites: HOSP.concat(['At Home / Remote']), shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } }));
    if (o.phys) o.phys(S.physicians, base);
    S.holidays = clone(ROWS); S.holidayDefs = clone(DEFS); S.irCalls = clone(CALLS); S.irShifts = clone(SHIFTS);
    if (o.rows) o.rows(S.holidays);
    if (o.more) o.more();
    S.holNeeds = o.holNeeds || {};
    S.nextId = 200000;
    _isRestoring = false; fresh();
    await P.load();
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0; S.auditLog = [];
    P.asked.length = 0; P.toasts.length = 0; P.mails.length = 0;
  };
  const views = (g, date) => {
    const info = _holIRDateInfo(g, date), cov = _holDateCoverage(date);
    return {
      banner: cov ? cov.open.map(o => o.label) : [],
      unfilled: _scanUnfilled({ fromYM: date.slice(0, 7), months: 1, cat: 'all' })
        .filter(x => x.cat === 'holiday' && x.group === g && String(x.date || '').slice(0, 7) === date.slice(0, 7)).map(x => T(x.detail)),
      grid: info ? (info.conflict ? 'conflict' : info.winner ? 'held by ' + info.winner.physId : info.idle ? 'nobody on call: ' + info.idle.physId : 'not assigned yet') : 'regular day',
      note: info ? T(_holIRGridNoteHtml(info).replace(/<[^>]+>/g, ' ')) : '',
    };
  };
  const setFte = async (id, dr, ir) => {          // Physicians → ✏ → Save
    nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); await P.wait(30);
    editPhys(id); await P.wait(20);
    document.getElementById('p-drfte').value = String(dr);
    document.getElementById('p-irfte').value = String(ir);
    P.gesture(); submitPhys(); await P.wait(30);
  };
  const persisted = () => { const d = {}; _PERSISTED_KEYS.forEach(k => { if (S[k.key] !== undefined) d[k.key] = clone(S[k.key]); }); return d; };
  const slotTxt = () => _holIRConflicts().map(s => s.key + ': ' + s.holders.map(x => x.physId + (x.call ? '*' : '')).join('+'));
  const dec = () => ({
    rows: S.holidays.filter(h => h.date.startsWith('2026-12')).map(h => h.group + ':' + h.physId + ':' + h.date + ':' + h.name).sort(),
    calls: S.irCalls.filter(c => c.date.startsWith('2026-12')).map(c => c.irGroup + '|' + c.callType + '|' + c.date + '|' + c.physId + '|' + c.notes).sort(),
    drShifts: S.drShifts.filter(s => s.date.startsWith('2026-12')).map(s => s.physId + ':' + s.date).sort(),
  });
`;
const run = (page, body) => page.evaluate(new Function('args', `return (async ({ XM27, TG27, defY, rowsY, ROWS, DEFS, CALLS, SHIFTS, PHYS }) => {
  const defYf = new Function('return ' + defY)(); const rowsYf = new Function('return ' + rowsY)(); ${PRELUDE} ${body} })(args);`),
  { XM27, TG27, defY: defY.toString(), rowsY: rowsY.toString(), ROWS, DEFS, CALLS, SHIFTS, PHYS });
const QUIET = { saves: 0, same: true, audit: 0 };

// More helpers in the page: zero(id) (IR FTE 0, MIXED), gridAdd() (IR week grid pick → regular call), wb(yr) (the
// All Call workbook's sheets, captured instead of downloaded), unf(ym, g) (Unfilled Slots' holiday rows).
const EXTRA = `
  const zero = id => list => { const p = list.find(x => x.id === id); p.irFte = 0; p.role = 'MIXED'; p.drFte = 1; };
  const gridAdd = (physId, date, callType, group) => { P.gesture(); addIRCallFromGrid({ value: String(physId) }, date, callType, group); };
  const wb = yr => { const o = _xlsxDownload; let got = null; _xlsxDownload = (n, s) => { got = s; }; const pr = window.prompt; window.prompt = () => String(yr);
    try { exportAllCallWorkbook(yr); } finally { _xlsxDownload = o; window.prompt = pr; }
    const out = {}; (got || []).forEach(s => { out[s.name] = s.rows; }); return out; };
  const unf = (ym, g) => _scanUnfilled({ fromYM: ym, months: 1, cat: 'all' }).filter(x => x.cat === 'holiday' && (!g || x.group === g)).map(x => T(x.detail));
`;
const runA = (page, body) => page.evaluate(new Function('args', `return (async ({ XM27, TG27, defY, rowsY, ROWS, DEFS, CALLS, SHIFTS, PHYS }) => {
  const defYf = new Function('return ' + defY)(); const rowsYf = new Function('return ' + rowsY)(); ${PRELUDE} ${EXTRA} ${body} })(args);`),
  { XM27, TG27, defY: defY.toString(), rowsY: rowsY.toString(), ROWS, DEFS, CALLS, SHIFTS, PHYS });
const LD27 = ['2027-09-04', '2027-09-05', '2027-09-06'];   // Labor Day 2027: Sat–Mon (the Fri→Mon record is Fri Sep 3)
// More in the page (attacker 2): regOnHol(y) — regular IR calls on a pool's holiday call; dbl() — slots with more
// than one call.
const EXTRA_B = `
  const regOnHol = (y) => {
    const bad = [];
    (S.irCalls || []).filter(c => String(c.date).startsWith(String(y)) && !_isHolidaySyncedCall(c)).forEach(c => {
      if (c.callType === 'weekend' && _irHolidayWeekend(c.date, c.irGroup)) bad.push('wk ' + c.irGroup + ' ' + c.date + ' ' + c.physId);
      if (c.callType === 'daily' && _irHolidayWeekday(c.date, c.irGroup)) bad.push('day ' + c.irGroup + ' ' + c.date + ' ' + c.physId);
    });
    return bad;
  };
  const dbl = () => {
    const m = new Map();
    (S.irCalls || []).forEach(c => { const k = c.irGroup + '|' + c.callType + '|' + c.date; m.set(k, (m.get(k) || []).concat(c.physId + (_isHolidaySyncedCall(c) ? 'H' : ''))); });
    return [...m].filter(([k, v]) => v.length > 1).map(([k, v]) => k + ': ' + v.join('+'));
  };
`;
const runB = (page, body) => run(page, EXTRA_B + body);

test('a regular call put on an idle holiday Monday goes, and is named, when the holder is put back on the Fri→Mon holiday call by Physicians → Save or by Keep — as after ↔', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runA(page, `
    const LD = ${JSON.stringify(LD27)};
    const out = {};
    // (a) S1 (IR FTE 0) holds Labor Day 2027 (Sat–Mon): nobody is on its call. A regular IR South call is put on the
    // holiday Monday from the week grid (the app asks, as rs-v145 lets it), then S1's IR FTE is given back.
    P.build({ defs: [defYf(500, 'Labor Day', 2027, LD)], rows: rowsYf(600, 'Labor Day', 2027, LD, 1, 'IR-South'), phys: zero(1), sync: true });
    await P.load();
    S.irShifts.push({ id: 90001, physId: 2, date: '2027-09-06', shift: '1st', site: 'CHS', sub: '', notes: '', irGroup: 'South' });
    P.asked.length = 0;
    gridAdd(2, '2027-09-06', 'daily', 'South');
    out.asked = P.asked.slice();
    out.added = P.onCall(['2027-09-06'], 'South');
    P.toasts.length = 0; S.auditLog = [];
    await setFte(1, 0.5, 0.5);
    out.saveMonday = P.onCall(['2027-09-06'], 'South');
    out.saveToasts = P.toasts.filter(t => /regular/.test(t));
    out.saveAudit = P.audits(/replacedRegularCall/).length;
    out.saveLoad = await P.load();
    out.saveAfterLoad = P.onCall(['2027-09-06'], 'South');
    // (b) two holders with no IR FTE, a regular Monday call put there, then "Keep S1" on the conflict
    P.build({ defs: [defYf(500, 'Labor Day', 2027, LD)], rows: rowsYf(600, 'Labor Day', 2027, LD, 1, 'IR-South').concat(rowsYf(610, 'Labor Day', 2027, LD, 2, 'IR-South')),
      phys: list => { zero(1)(list); zero(2)(list); }, sync: true });
    await P.load();
    S.irShifts.push({ id: 90002, physId: 3, date: '2027-09-06', shift: '1st', site: 'STFS', sub: '', notes: '', irGroup: 'South' });
    gridAdd(3, '2027-09-06', 'daily', 'South');
    out.keepAdded = P.onCall(['2027-09-06'], 'South');
    await P.nav('assignments');
    P.toasts.length = 0;
    P.gesture(); await holConflictKeep('South', 'weekend', '2027-09-03', 1); await P.wait(10);
    out.keepMonday = P.onCall(['2027-09-06'], 'South');
    out.keepToasts = P.toasts.filter(t => /regular/.test(t));
    // (c) the control: the same idle Monday, the block handed to S3 with ↔ — the regular call goes and is named
    P.build({ defs: [defYf(500, 'Labor Day', 2027, LD)], rows: rowsYf(600, 'Labor Day', 2027, LD, 1, 'IR-South'), phys: zero(1), sync: true });
    await P.load();
    S.irShifts.push({ id: 90001, physId: 2, date: '2027-09-06', shift: '1st', site: 'CHS', sub: '', notes: '', irGroup: 'South' });
    gridAdd(2, '2027-09-06', 'daily', 'South');
    await P.nav('assignments');
    P.toasts.length = 0;
    P.reassign(600, 3, 'block');
    out.reassignMonday = P.onCall(['2027-09-06'], 'South');
    out.reassignToasts = P.toasts.filter(t => /regular/.test(t));
    return out;
  `);
  expect(r.asked.join(' | ')).toContain('Add a regular call anyway?');
  expect(r.added).toEqual({ '2027-09-06': '2:daily:' });                  // the regular call was put there
  expect(r.reassignMonday).toEqual({ '2027-09-06': '3:weekend:HOLIDAY' });  // control: ↔ takes it off the Monday
  expect(r.reassignToasts.join(' ')).toContain("S2, T's IR South call of Mon Sep 6, 2027");
  expect(r.saveLoad).toEqual(QUIET);
  // Physicians → Save / Keep put S1 on the Fri→Mon holiday call again, and the regular Monday call stays next to it
  expect(r.keepAdded).toEqual({ '2027-09-06': '3:daily:' });
  expect({
    save: { monday: r.saveMonday, afterLoad: r.saveAfterLoad, named: r.saveToasts.join(' ') },
    keep: { monday: r.keepMonday, named: r.keepToasts.join(' ') },
  }).toEqual({
    save: { monday: { '2027-09-06': '1:weekend:HOLIDAY' }, afterLoad: { '2027-09-06': '1:weekend:HOLIDAY' },
      named: expect.stringContaining("S2, T's IR South call of Mon Sep 6, 2027") },
    keep: { monday: { '2027-09-06': '1:weekend:HOLIDAY' }, named: expect.stringContaining("S3, T's IR South call of Mon Sep 6, 2027") },
  });
});

test('when the only holder of an IR holiday has no IR FTE, Define Holidays, the draw and the All Call workbook say nobody is on its call — as the week grid, Unfilled Slots and the banner do', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runA(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27)],
      rows: rowsYf(600, 'Thanksgiving', 2027, TG27, 1, 'IR-South').concat(rowsYf(610, 'Thanksgiving', 2027, TG27, 11, 'IR-North')), phys: zero(1), sync: true });
    const out = { onCall: P.onCall(['2027-11-25', '2027-11-26'], 'South'), v: views('South', '2027-11-25'), load: await P.load() };
    await P.nav('define'); renderHolDefList();
    out.card = [...document.querySelectorAll('#holdef-list .card')].map(c => T(c.textContent)).find(t => t.startsWith('Thanksgiving 2027'));
    await P.nav('auto');
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'IR-South'; previewHolRandom();
    out.draw = T(document.getElementById('haa-box').textContent);
    const w = wb(2027);
    out.open = (w['Open slots'] || []).filter(x => x[3] === 'South' && ['2027-11-25', '2027-11-26'].includes(x[0])).map(x => x.join(' | '));
    return out;
  `);
  // what rs-v145 made these views say: nobody is on IR South's Thanksgiving call
  expect(r.onCall).toEqual({ '2027-11-25': '—', '2027-11-26': '—' });
  expect(r.load).toEqual(QUIET);
  expect(r.v.grid).toBe('nobody on call: 1');
  expect(r.v.banner).toContain('IR South');
  expect(r.v.unfilled.join(' ')).toContain('has no IR FTE or call FTE now — nobody is on holiday call');
  // the other views still read it as held
  expect({
    pillReadsHeld: /IR South: 1\/1/.test(r.card),
    drawSaysAllAssigned: /All holiday slots are already assigned/.test(r.draw),
    workbookOpenRows: r.open.length > 0,
  }, 'card: ' + r.card + '\\ndraw: ' + r.draw).toEqual({ pillReadsHeld: false, drawSaysAllAssigned: false, workbookOpenRows: true });
});

test('Unfilled Slots lists an empty IR holiday call slot once when two holidays share it', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runA(page, `
    // S1 (IR FTE 0) holds Thanksgiving 2027 for IR South; "TG Thu" (Thu Nov 25) has an IR South slot nobody holds
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27), defYf(501, 'TG Thu', 2027, ['2027-11-25'])],
      rows: rowsYf(600, 'Thanksgiving', 2027, TG27, 1, 'IR-South').concat(rowsYf(610, 'Thanksgiving', 2027, TG27, 11, 'IR-North'), rowsYf(620, 'TG Thu', 2027, ['2027-11-25'], 11, 'IR-North')),
      phys: zero(1), sync: true });
    const u = unf('2027-11', 'South');
    return { onCall: P.onCall(['2027-11-25'], 'South'), unf: u, thu: u.filter(x => /Thu Nov 25/.test(x)), banner: views('South', '2027-11-25').banner };
  `);
  expect(r.onCall).toEqual({ '2027-11-25': '—' });
  expect(r.banner.filter(x => x === 'IR South').length).toBe(1);
  expect(r.thu.length, r.unf.join('\\n')).toBe(1);
});

test('a Thu + Sat Thanksgiving holder is on the Fri→Mon call: the out-of-line notice and the draw do not say nobody is on holiday call for Sunday', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runA(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27)],
      rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25', '2027-11-27'], 1, 'IR-South').concat(rowsYf(610, 'Thanksgiving', 2027, TG27, 11, 'IR-North')), sync: true });
    const out = { onCall: P.onCall(['2027-11-28'], 'South'), unf: unf('2027-11', 'South'), banner: views('South', '2027-11-28').banner };
    out.notice = T(_holAlignWarnHtml(null).replace(/<[^>]+>/g, ' '));
    await P.nav('auto');
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'IR-South'; previewHolRandom();
    out.draw = T(document.getElementById('haa-box').textContent);
    return out;
  `);
  expect(r.onCall).toEqual({ '2027-11-28': '1:weekend:HOLIDAY' });    // S1 is on call on Sunday
  expect(r.unf).toEqual([]);
  expect(r.banner).not.toContain('IR South');
  expect(r.notice).toContain('holds Thu Nov 25 + Sat Nov 27 only, not Sun Nov 28');   // the lack itself is said
  expect({ notice: /nobody is on holiday call/.test(r.notice), draw: /nobody is on holiday call for Sun Nov 28/.test(r.draw) },
    'notice: ' + r.notice + '\\ndraw: ' + r.draw).toEqual({ notice: false, draw: false });
});

test('the draw gives a holiday that shares a day with another holiday drawn in the same run to the holders of that day — none of its days is left open or called held', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runA(page, `
    const out = {};
    // DR: "Christmas Eve" (Fri Dec 24, 2027) and "Christmas" (Fri Dec 24 – Sun Dec 26); Holiday Call Needs: 2 (Day)
    P.build({ defs: [defYf(500, 'Christmas Eve', 2027, ['2027-12-24'], { irSlotsByGroup: {} }), defYf(501, 'Christmas', 2027, ['2027-12-24', '2027-12-25', '2027-12-26'], { irSlotsByGroup: {} })],
      dr: 6, needs: { '': { day: 2, swing: 0 } }, sync: true });
    await P.nav('auto');
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'DR'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    out.drBox = T(document.getElementById('haa-box').textContent);
    P.gesture(); await applyHolRandom(); await P.wait(20);
    out.drOpen = ['2027-12-25', '2027-12-26'].map(d => { const c = _holDateCoverage(d); return d + ' ' + (c ? c.open.map(o => o.label + ' ' + o.open + '/' + o.need).join(',') : ''); });
    // IR South: "TG Thu" (Thu Nov 25, 1 slot) and Thanksgiving (Thu + Sat–Sun, 2 slots)
    P.build({ defs: [defYf(510, 'TG Thu', 2027, ['2027-11-25']), defYf(511, 'Thanksgiving', 2027, TG27, { irSlotsByGroup: { North: 1, South: 2 } })], sync: true });
    await P.nav('auto');
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'IR-South'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    out.irBox = T(document.getElementById('haa-box').textContent);
    P.gesture(); await applyHolRandom(); await P.wait(20);
    out.irUnf = unf('2027-11', 'South');
    out.irCheck = P.check(); out.irConflicts = slotTxt(); out.irLoad = await P.load();
    return out;
  `);
  expect({ drOpen: r.drOpen, drSaysHeld: /Christmas \[DR\][^.]*drawn in this run/.test(r.drBox) && /those days are already held/.test(r.drBox) },
    r.drBox).toEqual({ drOpen: ['2027-12-25 ', '2027-12-26 '], drSaysHeld: false });
  expect({ irUnf: r.irUnf, irSaysHeld: /Thanksgiving \[IR South\][^.]*drawn in this run/.test(r.irBox) }, r.irBox).toEqual({ irUnf: [], irSaysHeld: false });
  expect({ check: r.irCheck, conflicts: r.irConflicts, load: r.irLoad }).toEqual({ check: [], conflicts: [], load: QUIET });
});

test('"Keep" writes nothing when the month was locked (here or on another device) while its dialog was open — as ✕', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runA(page, `
    const out = {};
    await buildLive(); await P.nav('assignments');
    out.conf0 = slotTxt();
    _rsConfirm = async o => { await P.load(d => { d.lockedMonths = ['2026-12']; }); return true; };   // locked while the dialog is open
    P.toasts.length = 0; S.auditLog = []; P.gesture(); await holConflictKeep('South', 'weekend', '2026-12-25', 205); await P.wait(10);
    out.locked = S.lockedMonths.slice();
    out.rows206 = P.rows('IR-South').filter(x => x.startsWith('206:2026-12'));
    out.audits = P.audits(/^holiday\\./); out.toasts = P.toasts.slice();
    // the control: ✕ in the same situation
    await buildLive(); await P.nav('assignments');
    _rsConfirm = async o => { _holScopePick = 'block'; await P.load(d => { d.lockedMonths = ['2026-12']; }); return true; };
    P.toasts.length = 0; P.gesture(); await deleteHoliday(100399); await P.wait(10);
    out.delRows206 = P.rows('IR-South').filter(x => x.startsWith('206:2026-12')); out.delToasts = P.toasts.slice();
    return out;
  `);
  expect(r.conf0).toEqual(['South|weekend|2026-12-25: 205+206*']);
  expect(r.locked).toEqual(['2026-12']);
  expect(r.delRows206).toEqual(['206:2026-12-25', '206:2026-12-26', '206:2026-12-27']);   // control: ✕ refuses
  expect(r.delToasts).toContain('🔒 2026-12 is locked. Unlock from Settings to edit.');
  expect({ rows206: r.rows206, audits: r.audits, toasts: r.toasts }).toEqual({
    rows206: ['206:2026-12-25', '206:2026-12-26', '206:2026-12-27'], audits: [], toasts: ['🔒 2026-12 is locked. Unlock from Settings to edit.'] });
});


// ── A second device ─────────────────────────────────────────────────────────────────────────────────────────────
test('↔ Reassign moves nothing when another device reassigned the block while its dialog was open — the new holder keeps it (as ✕ and Keep)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runB(page, `
    await buildLive();
    const A0 = persisted();
    await P.nav('assignments');
    P.reassign(100399, 207, 'block');                               // device B: ↔ P206's Christmas Day 2026 block → P207
    const B = persisted();
    await P.load(d => Object.assign(d, A0));                              // this device still has the old state
    _undoStack = []; S.auditLog = []; P.toasts.length = 0;
    const out = { before: P.onCall(['2026-12-25'], 'South') };
    P.gesture(); reassignHoliday(100399); await P.wait(10);          // this device: ↔ on P206's block
    out.dialog = T(document.getElementById('link-modal-body').textContent);
    await P.load(d => Object.assign(d, B)); _refreshCurrentPage();        // B's save arrives while the dialog is open (the page is redrawn, as on a pull)
    out.dialogOpen = document.getElementById('link-modal').classList.contains('open');
    document.getElementById('hol-reassign-sel').value = '205';
    P.gesture(); doReassignHoliday(100399); await P.wait(20);
    out.rows207 = P.rows('IR-South').filter(x => x.startsWith('207:2026-12'));
    out.rows205 = P.rows('IR-South').filter(x => /^205:2026-12-2[5-7]/.test(x));
    out.onCall = P.onCall(['2026-12-25'], 'South');
    out.moved = S.auditLog.filter(a => a.action === 'holiday.reassign' && a.detail.from === 207).map(a => a.detail.from + '→' + a.detail.to);   // B's own 206→207 arrives with its state
    out.toasts = P.toasts.slice();
    return out;
  `);
  expect(r.before).toEqual({ '2026-12-25': '206:weekend:HOLIDAY' });
  expect(r.dialog).toContain('P206, T keeps');                       // the dialog names P206's block
  expect(r.dialogOpen).toBe(true);
  expect({ rows207: r.rows207, onCall: r.onCall, moved: r.moved }, 'P207 lost the block the dialog never named; rows of 205 now ' + r.rows205.join(',')).toEqual({
    rows207: ['207:2026-12-25', '207:2026-12-26', '207:2026-12-27'], onCall: { '2026-12-25': '207:weekend:HOLIDAY' }, moved: [] });
  expect(r.toasts.join(' | ')).toContain('changed while the dialog was open');
});

// ── The IR call list ────────────────────────────────────────────────────────────────────────────────────────────
test('✏ on the IR call list does not move a regular call onto a held holiday call slot (Thanksgiving Thursday, the Labor Day weekend, the Labor Day Monday); the next load writes nothing', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runB(page, `
    await buildLive({ more: () => {
      S.irCalls.push({ id: 190001, physId: 200, date: '2027-11-23', callType: 'daily', irGroup: 'South', site: '', notes: '' });
      S.irCalls.push({ id: 190003, physId: 207, date: '2027-09-10', callType: 'weekend', irGroup: 'South', site: 'STFS', notes: '' });
      S.irCalls.push({ id: 190004, physId: 207, date: '2027-09-14', callType: 'daily', irGroup: 'South', site: '', notes: '' });
    } });
    nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]')); await P.wait(20);
    if (typeof irBuilderTab === 'function') irBuilderTab('list'); await P.wait(10);
    const edit = async (id, date, ym) => {                         // IR call list → ✏ → a new date → ✓
      document.getElementById('irl-mo').value = ym; renderIRList();
      P.gesture(); startEditIRCall(id); await P.wait(10);
      document.getElementById('irle-date-' + id).value = date;
      saveEditIRCall(id); await P.wait(10);
    };
    P.answer = () => false;                                         // any question is answered "no"
    await edit(190001, '2027-11-25', '2027-11');                    // Thanksgiving Thursday (P103840's holiday call)
    await edit(190003, '2027-09-03', '2027-09');                    // the Labor Day weekend (P205's)
    await edit(190004, '2027-09-06', '2027-09');                    // the Labor Day Monday
    P.answer = null;
    const out = { asked: P.asked.length, onCall: P.onCall(['2027-11-25', '2027-09-03', '2027-09-06'], 'South'), dbl: dbl(), reg: regOnHol(2027), check: P.check() };
    const a0 = S.auditLog.length;
    out.load = await P.load();
    out.loadAudits = S.auditLog.slice(a0).map(a => a.action + ' ' + a.detail.physId + ' ' + a.detail.date);
    return out;
  `);
  expect({ dbl: r.dbl, reg: r.reg, check: r.check }, 'on call: ' + JSON.stringify(r.onCall) + ' · questions asked: ' + r.asked + ' · next load: ' + JSON.stringify(r.load) + ' ' + r.loadAudits.join('; ')).toEqual({ dbl: [], reg: [], check: [] });
  expect(r.load, 'the load removed: ' + r.loadAudits.join('; ')).toEqual(QUIET);
  expect(r.asked).toBe(3);                                         // each move was refused with a word (held by …)
});

// ── Paired procedure shifts ─────────────────────────────────────────────────────────────────────────────────────
test('a regular weekday call that holiday call takes the place of goes with its paired IR procedure shift — a holiday Monday (Labor Day) and a holiday Thursday (Thanksgiving)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runB(page, `
    await buildLive();
    await P.nav('assignments');
    _rsConfirm = async () => { _holScopePick = 'block'; return true; };
    await P.del(106043); await P.del(106490);                       // Labor Day 2027 (P205) and Thanksgiving 2027 (P103840) are open again
    // the IR call form: a regular South call on the open holiday Monday and Thursday — asked, answered yes
    nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]')); await P.wait(20);
    const add = (pid, date) => {
      const set = (id, v) => { const e = document.getElementById(id); if (e) { if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === String(v))) { const o = document.createElement('option'); o.value = String(v); e.appendChild(o); } e.value = String(v); } };
      set('ird-phys', pid); set('ird-date', date); set('ird-ctype', 'daily'); set('ird-grp', 'South'); set('ird-site', ''); set('ird-notes', '');
      P.gesture(); addIRCallManual();
    };
    add(207, '2027-09-06'); add(200, '2027-11-25');
    const sh = () => S.irShifts.filter(s => (s.date === '2027-09-06' || s.date === '2027-11-25')).map(s => s.physId + ':' + s.date + ':' + s.notes).sort();
    const out = { regular: P.onCall(['2027-09-06', '2027-11-25'], 'South'), shifts0: sh() };
    await P.nav('assignments');
    out.a1 = P.assign(203, '2027-09-04', 'IR-South', 'Labor Day', 2027);
    out.a2 = P.assign(201, '2027-11-25', 'IR-South', 'Thanksgiving', 2027);
    out.onCall = P.onCall(['2027-09-03', '2027-09-06', '2027-11-25'], 'South');
    out.shifts = sh();
    out.toasts = P.toasts.filter(t => /took the place/.test(t));
    out.load = await P.load();
    return out;
  `);
  expect(r.regular).toEqual({ '2027-09-06': '207:daily:', '2027-11-25': '200:daily:' });
  expect(r.shifts0).toEqual(['200:2027-11-25:Auto-paired with IR call (manual-add)', '207:2027-09-06:Auto-paired with IR call (manual-add)']);
  expect(r.onCall).toEqual({ '2027-09-03': '203:weekend:HOLIDAY', '2027-09-06': '203:weekend:HOLIDAY', '2027-11-25': '201:daily:HOLIDAY' });
  expect(r.toasts.join(' ')).toContain("P207, T's IR South call of Mon Sep 6, 2027");
  // P207 and P200 have no call on those days any more: their paired procedure shifts go with the calls
  expect(r.shifts).toEqual(['201:2027-11-25:Auto-paired with IR call (holiday-sync)']);
  expect(r.load).toEqual(QUIET);
});
test('"Keep" says so when the physician it keeps lost their block on another device while its dialog was open', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runB(page, `
    await buildLive();
    const A0 = persisted();
    await P.nav('assignments');
    _rsConfirm = async () => { _holScopePick = 'block'; return true; };
    await P.del(17887);                                             // device B: ✕ P205's "Christmas" block
    const B = persisted();
    await P.load(d => Object.assign(d, A0));
    _undoStack = []; S.auditLog = []; P.toasts.length = 0; P.asked.length = 0;
    _rsConfirm = async o => { P.asked.push(T(String(o.bodyHtml).replace(/<[^>]+>/g, ' '))); await P.load(d => Object.assign(d, B)); _refreshCurrentPage(); return true; };
    P.gesture(); await holConflictKeep('South', 'weekend', '2026-12-25', 205); await P.wait(20);
    return { asked: P.asked.slice(), rows206: P.rows('IR-South').filter(x => x.startsWith('206:2026-12')), toasts: P.toasts.slice() };
  `);
  expect(r.asked[0]).toContain('P205, T keeps IR South');
  expect(r.rows206).toEqual(['206:2026-12-25', '206:2026-12-26', '206:2026-12-27']);   // nothing removed — right
  expect(r.toasts.join(' | '), 'Keep P205 was clicked; nothing happened and nothing was said').toContain('changed while the dialog was open');
});

// ── Undo / Redo ─────────────────────────────────────────────────────────────────────────────────────────────────
test('Undo steps back over a regular IR call edit without also undoing the holiday ↔ before it (Redo likewise)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await runB(page, `
    await buildLive({ more: () => { S.irCalls.push({ id: 190004, physId: 207, date: '2027-05-25', callType: 'daily', irGroup: 'South', site: '', notes: '' }); } });
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0; _undoBaseline();                    // the load's undo entry
    const memorial = () => S.holidays.filter(h => h.name === 'Memorial Day' && h.year === 2027).map(h => h.physId).join(',');
    const call = () => (S.irCalls.find(c => c.id === 190004) || {}).date;
    await P.nav('assignments');
    P.reassign(106047, 201, 'block'); await P.wait(600);            // 1. ↔ Memorial Day 2027 (South) P200 → P201
    nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]')); await P.wait(20);
    document.getElementById('irl-mo').value = '2027-05'; renderIRList();
    P.gesture(); startEditIRCall(190004); await P.wait(10);          // 2. IR call list ✏: P207's Tue May 25 call → Wed May 26
    document.getElementById('irle-date-190004').value = '2027-05-26'; saveEditIRCall(190004); await P.wait(600);
    const out = { after: memorial() + ' / ' + call(), presses: 0 };
    while (call() === '2027-05-26' && out.presses < 3) { undoLastEdit(); out.presses++; await P.wait(600); }
    out.callUndone = memorial() + ' / ' + call();                   // the call edit is undone: is the ↔ still there?
    redoLastEdit(); await P.wait(600);
    out.redo1 = memorial() + ' / ' + call();
    return out;
  `);
  expect(r.after).toBe('201,201,201 / 2027-05-26');
  expect(r.callUndone, 'Undo pressed ' + r.presses + '×').toBe('201,201,201 / 2027-05-25');     // was: '200,200,200 / 2027-05-25' — the ↔ went too
  expect(r.redo1).toBe('201,201,201 / 2027-05-26');
});

// ── DR ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('a DR holiday assignment kept on a date its holiday no longer has: DR Auto-Assign and the next load agree about that day', async ({ page }) => {
  test.setTimeout(180000);
  await bootA1(page);
  const r = await runB(page, `
    await buildLive({ more: () => { S.holidayDefs.push({ id: 120000, name: 'Black Friday', year: 2027, dates: ['2027-11-26'], drSlots: 1, irSlotsByGroup: {} }); } });
    S.siteSlots = {}; ['CHN', 'CHE', 'CHS', 'STFS'].forEach(s => { for (let w = 1; w <= 5; w++) S.siteSlots[s + '|' + w + '|1st'] = 1; });
    await P.nav('assignments');
    P.assign(301, '2027-11-26', 'DR', 'Black Friday', 2027);         // D301 holds DR "Black Friday" (Fri Nov 26)
    await P.nav('define');                                          // Define Holidays → ✏: Fri Nov 26 → Mon Nov 29, "Save and KEEP that assignment"
    P.answer = m => /KEEP/.test(m) ? true : /remove (it|them) with the date/.test(m) ? false : true;
    P.editDef(120000, { remove: ['2027-11-26'], add: ['2027-11-29'] });
    P.answer = null;
    const out = { kept: S.holidays.filter(h => h.group === 'DR' && h.date === '2027-11-26').map(h => h.physId), loadAfterKeep: await P.load() };
    nav('auto-assign', document.querySelector('.snav-item[data-pg="auto-assign"]')); await P.wait(20);
    document.getElementById('aa-mo').value = '2027-11'; document.getElementById('aa-type').value = 'weekday';
    const per = document.getElementById('aa-period'); if (per) per.value = 'month';
    previewAA();
    for (let i = 0; i < 100 && !(S.aaPreview || []).length; i++) await P.wait(50);
    P.gesture(); applyAA(); await P.wait(50);
    const on26 = () => S.drShifts.filter(s => s.date === '2027-11-26' && s.shift === '1st').map(s => s.physId).sort();
    out.booked = on26();
    out.load = await P.load();
    out.afterLoad = on26();
    return out;
  `);
  expect(r.kept).toEqual([301]);
  expect(r.loadAfterKeep).toEqual(QUIET);
  expect(r.booked.length, 'DR Auto-Assign booked ' + r.booked.join(',') + ' on Fri Nov 26').toBeGreaterThan(0);
  expect({ load: r.load, afterLoad: r.afterLoad }).toEqual({ load: QUIET, afterLoad: r.booked });   // was: the load deleted every 1st shift there but D301's
});

