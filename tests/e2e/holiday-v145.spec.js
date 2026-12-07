// rs-v145 — the attack on the rs-v144 fix stage (live since 2026-12-04), and what it found. Each test states a
// rule the holiday pages keep; the id names the finding ("v145-A1-…": attacker 1, "v145-A2-…": attacker 2):
//  • A1-01 two-slot pool: the holder taken off the call kept its paired procedure shift
//  • A1-02 a slot whose only holder left has no IR FTE read as "held"; nobody was on call
//  • A1-03 Bring holidays in line dropped a partial holder in a locked month without a line
//  • A1-04 a second holiday on the slot made two rightful holders of a two-slot holiday a conflict
//  • A1-05 Physicians → Save left the holiday mirror to the next load
//  • A1-06 ✏ / ↔ of an "Imported history" record wrote the IR calendar of a past date
//  • A1-07 a Thu + Sat holder on the Fri→Mon call: Sunday read as "nobody on holiday call"
//  • A1-08 a Jan 1–2 block's IR call is dated Fri Dec 31: ↔ rewrote it in a locked December
//  • A1-09 ✏ put a DR-only physician on an IR holiday row with no question
//  • A1-10 a no-op ✏ Save wrote an audit entry and an undo step
//  • A2-01 / A2-02 ✕ and Keep acted on whoever held the rows when clicked, not on whom the dialog named
//  • A2-03 the draw wrote into a locked month; A2-04 it put two holders on one slot (two holidays, one day)
//  • A2-05 / A2-06 renaming / deleting a held holiday in a locked month
//  • A2-07 Define Holidays read a slot held through another holiday as open
//  • A2-08 a holiday Monday's regular daily call stayed next to the Fri→Mon holiday call
// Harness: window.A1 (holiday-v144-a1-lib.js) — South 1, 2, 3 · North 11, 12, 13 · DR 300…; P.check() is the IR
// mirror against _holIRSlotPlan; P.load() is a load / an update from another device. buildLive(): the live
// practice's holiday slices (dbg/hol144/livesim, read-only copy, 2026-12-04) plus DR physicians 300–305.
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

// ── IR mirror and views ─────────────────────────────────────────────────────────────────────────────────────────
test('v145-A1-01: in a pool with two holiday slots, the holder the Assign form takes off the call keeps no auto-paired procedure shift, now or after a load', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27, { irSlotsByGroup: { North: 1, South: 2 } })],
      rows: rowsYf(600, 'Thanksgiving', 2027, TG27, 1, 'IR-South'), sync: true });
    const out = { on0: P.onCall(['2027-11-25'], 'South'), shifts0: P.shifts() };
    await P.nav('assignments');
    out.added = P.assign(2, '2027-11-25', 'IR-South', 'Thanksgiving', 2027);
    out.onCall = P.onCall(['2027-11-25'], 'South');
    out.conflicts = _holIRConflicts().length;
    out.check = P.check();
    out.shifts = P.shifts();
    out.load = await P.load();
    out.checkAfterLoad = P.check();
    return out;
  `);
  expect(r.on0).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect(r.shifts0).toEqual([expect.stringMatching(/^1:2027-11-25:.*holiday-sync/)]);
  expect(r.added).toBe(3);
  expect(r.onCall).toEqual({ '2027-11-25': '2:daily:HOLIDAY' });   // the Assign form puts the physician just added on the call
  expect(r.conflicts).toBe(0);                                     // two holders, two slots
  expect(r.check, 'right after the Assign · shifts ' + r.shifts.join(' ; ')).toEqual([]);
  expect(r.shifts).toEqual([expect.stringMatching(/^2:2027-11-25:.*holiday-sync/)]);
  expect(r.load).toEqual(QUIET);
  expect(r.checkAfterLoad).toEqual([]);
});

test('v145-A1-02: when the only holder left on an IR holiday slot has no IR FTE and no call, every view says nobody is on that call and a regular call can still be added there (after a question)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    // S1 (IR FTE 0) holds Thanksgiving 2027; S2 holds "TG Thu" (Thu Nov 25) and is on the Thursday call
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27), defYf(501, 'TG Thu', 2027, ['2027-11-25'])],
      rows: rowsYf(600, 'Thanksgiving', 2027, TG27, 1, 'IR-South').concat(rowsYf(700, 'TG Thu', 2027, ['2027-11-25'], 2, 'IR-South')),
      phys: list => { const p = list.find(x => x.id === 1); p.irFte = 0; p.role = 'MIXED'; p.drFte = 1; }, sync: true });
    const out = { on0: P.onCall(['2027-11-25'], 'South') };
    P.gesture(); removePhys(2);                                     // S2 leaves the practice
    out.onCall = P.onCall(['2027-11-25'], 'South');
    out.views = views('South', '2027-11-25');
    out.sat = views('South', '2027-11-27');
    out.load = await P.load();
    P.asked.length = 0;
    out.regularAllowed = _holIRBlockAsk('South', 'daily', '2027-11-25');
    out.asked = P.asked.slice();
    return out;
  `);
  expect(r.on0).toEqual({ '2027-11-25': '2:daily:HOLIDAY' });
  expect(r.onCall).toEqual({ '2027-11-25': '—' });                  // nobody is on IR South call on Thanksgiving
  expect(r.load).toEqual(QUIET);
  expect(r.views.banner).toContain('IR South');
  expect(r.sat.banner).toContain('IR South');                       // the weekend too
  expect(r.views.grid).toBe('nobody on call: 1');
  expect(r.views.note).toContain('who has no IR FTE or call FTE now — nobody is on this holiday call');
  expect(r.views.unfilled.join(' | ')).toContain('S1, T holds Thu Nov 25 + Sat–Sun Nov 27–28, 2027 but has no IR FTE or call FTE now — nobody is on holiday call');
  expect(r.regularAllowed).toBe(true);
  expect(r.asked.join(' | ')).toContain('held by S1, T — who has no IR FTE or call FTE now, so nobody is on that call');
});

test('v145-A1-02: two holders of one slot who both have no IR FTE — the week grid says nobody is on that call (it read the IR calendar\'s holder off an empty slot)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, ['2027-11-25']), defYf(501, 'TG Thu', 2027, ['2027-11-25'])],
      rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South').concat(rowsYf(700, 'TG Thu', 2027, ['2027-11-25'], 2, 'IR-South')),
      phys: list => list.filter(x => x.id === 1 || x.id === 2).forEach(p => { p.irFte = 0; p.role = 'MIXED'; p.drFte = 1; }), sync: true });
    return { onCall: P.onCall(['2027-11-25'], 'South'), conflicts: _holIRConflicts().length, views: views('South', '2027-11-25'), load: await P.load() };
  `);
  expect(r.onCall).toEqual({ '2027-11-25': '—' });
  expect(r.conflicts).toBe(1);
  expect(r.views.grid).toBe('conflict');
  expect(r.views.note).toContain('none of them has IR FTE or call FTE now, so nobody is on this call');
  expect(r.views.banner).toContain('IR South');
  expect(r.load).toEqual(QUIET);
});

test('v145-A1-04: a pool with two holiday slots held by two physicians is no two-holder conflict when one of them also holds another holiday on the same call slot', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27, { irSlotsByGroup: { North: 1, South: 2 } }), defYf(501, 'Black Friday', 2027, ['2027-11-26'])],
      rows: rowsYf(600, 'Thanksgiving', 2027, TG27, 1, 'IR-South').concat(rowsYf(610, 'Thanksgiving', 2027, TG27, 2, 'IR-South'),
        rowsYf(620, 'Black Friday', 2027, ['2027-11-26'], 2, 'IR-South')), sync: true });
    await P.nav('assignments');
    const out = { conflicts: _holIRConflicts().map(s => s.key + ': ' + s.holders.map(x => x.physId).join('+')),
      keep: document.querySelectorAll('#hol-conflicts .hol-conflict-keep').length,
      sanity: _SANITY_CHECKS.find(c => c.id === 'holiday-ir-two-holders').fn().status, load: await P.load() };
    // a THIRD holder, of Black Friday only: no holiday all three hold — a conflict
    S.holidays.push({ id: 630, name: 'Black Friday', year: 2027, date: '2027-11-26', physId: 3, group: 'IR-South', sub: '', wshift: 'day', notes: '' });
    out.three = _holIRConflicts().map(s => s.key + ': ' + s.holders.map(x => x.physId).join('+'));
    return out;
  `);
  expect(r.load).toEqual(QUIET);
  expect(r.conflicts).toEqual([]);
  expect(r.keep).toBe(0);
  expect(r.sanity).toBe('ok');
  expect(r.three).toEqual(['South|weekend|2027-11-26: 1+2+3']);
});

test('v145-A1-07: a holder of Thanksgiving Thu and Sat is on the Fri→Mon weekend call, so Sunday is not reported as nobody on holiday call', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27)],
      rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25', '2027-11-27'], 1, 'IR-South').concat(rowsYf(610, 'Thanksgiving', 2027, TG27, 11, 'IR-North')), sync: true });
    const out = { onCall: P.onCall(['2027-11-26', '2027-11-28'], 'South'), views: views('South', '2027-11-28') };
    // a holder of Thu only: the weekend nobody is on IS reported
    S.holidays = S.holidays.filter(h => h.id !== 601); _resyncAllHolidaysCore();
    out.thuOnly = views('South', '2027-11-28');
    return out;
  `);
  expect(r.onCall).toEqual({ '2027-11-26': '1:weekend:HOLIDAY', '2027-11-28': '1:weekend:HOLIDAY' });
  expect(r.views.unfilled.join(' ')).not.toContain('nobody is on holiday call');
  expect(r.views.banner).not.toContain('IR South');
  expect(r.thuOnly.unfilled.join(' ')).toContain('S1, T holds Thu Nov 25 only — nobody is on holiday call for Sat–Sun Nov 27–28, 2027');
  expect(r.thuOnly.banner).toContain('IR South');
});

test('v145-A2-07: after "Keep P205" on the live Christmas 2026 slot, Define Holidays shows Christmas Day 2026 IR South as held through "Christmas", as every other view does — not 0/1 (open)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive();
    await P.nav('assignments');
    P.gesture(); await holConflictKeep('South', 'weekend', '2026-12-25', 205);
    const info = _holIRDateInfo('South', '2026-12-26');
    const unf = _scanUnfilled({ fromYM: '2026-12', months: 1, cat: 'all' }).filter(x => x.cat === 'holiday' && x.group === 'South').map(x => T(x.detail));
    await P.nav('auto');
    document.getElementById('haa-year').value = '2026'; document.getElementById('haa-grp').value = 'IR-South'; previewHolRandom();
    const drawNote = T(document.getElementById('haa-box').textContent);
    await P.nav('define'); renderHolDefList();
    const card = [...document.querySelectorAll('#holdef-list .card')].map(c => T(c.textContent)).find(t => t.startsWith('Christmas Day 2026'));
    return { onCall: P.onCall(['2026-12-25'], 'South'), grid: info && info.winner ? 'held by ' + info.winner.physId : 'open', unf, drawNote, card, check: P.check(), load: await P.load() };
  `);
  expect(r.onCall).toEqual({ '2026-12-25': '205:weekend:HOLIDAY' });
  expect(r.grid).toBe('held by 205');
  expect(r.unf).toEqual([]);
  expect(r.drawNote).toContain('already held through another holiday');
  expect(r.check).toEqual([]);
  expect(r.load).toEqual(QUIET);
  expect(r.card).not.toContain('IR South: 0/1');
  expect(r.card).toContain('IR South: held by P205, T through “Christmas”');
  expect(r.card).toContain('IR North: 0/1');                        // nobody holds North's: still open
});

// ── Physicians page ─────────────────────────────────────────────────────────────────────────────────────────────
test('v145-A1-05: a holder given IR FTE back on the Physicians page is put on the holiday call by that Save, in its one undo step — the next load saves nothing (sole holder, and holder kept with Keep on a weekday)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    const zero = list => { const p = list.find(x => x.id === 1); p.irFte = 0; p.role = 'MIXED'; p.drFte = 1; };
    const out = {};
    // (a) the sole holder, no IR FTE: no call
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, ['2027-11-25'])], rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South'), phys: zero, sync: true });
    out.a0 = P.onCall(['2027-11-25'], 'South');
    const u0 = _undoStack.length;
    await setFte(1, 0.5, 0.5);
    out.aFte = _physById(1).irFte;
    out.aSaved = P.onCall(['2027-11-25'], 'South');
    out.aUndo = _undoStack.length - u0;
    const top = _undoStack[_undoStack.length - 1];
    out.aTop = top ? (top.snap.irCalls || []).filter(c => c.date === '2027-11-25').map(c => c.physId + ':' + c.notes) : null;
    let a0 = S.auditLog.length;
    out.aLoad = await P.load(); out.aAudits = S.auditLog.slice(a0).map(a => a.action);
    // (b) Keep on a weekday slot for a holder with no IR FTE: the call, no paired shift; IR FTE back → the shift
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, ['2027-11-25']), defYf(501, 'TG Thu', 2027, ['2027-11-25'])],
      rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South').concat(rowsYf(700, 'TG Thu', 2027, ['2027-11-25'], 2, 'IR-South')), phys: zero, sync: true });
    out.b0 = P.onCall(['2027-11-25'], 'South');
    await P.nav('assignments');
    P.gesture(); await holConflictKeep('South', 'daily', '2027-11-25', 1);
    out.bKept = P.onCall(['2027-11-25'], 'South');
    out.bLoadK = await P.load();
    await setFte(1, 0.5, 0.5);
    out.bShift = P.shifts();
    a0 = S.auditLog.length;
    out.bLoad = await P.load(); out.bAudits = S.auditLog.slice(a0).map(a => a.action);
    return out;
  `);
  expect(r.a0).toEqual({ '2027-11-25': '—' });
  expect(r.aFte).toBe(0.5);
  expect(r.aSaved).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });   // by the Save itself
  expect(r.aUndo).toBe(1);
  expect(r.aTop).toEqual([]);                                       // the one undo entry is the state before the whole Save (rs-v153)
  expect(r.b0).toEqual({ '2027-11-25': '2:daily:HOLIDAY' });
  expect(r.bKept).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect(r.bLoadK).toEqual(QUIET);
  expect(r.bShift).toEqual([expect.stringMatching(/^1:2027-11-25:.*holiday-sync/)]);
  expect({ a: r.aLoad, b: r.bLoad }, 'audits on the load: (a) ' + r.aAudits.join(', ') + ' (b) ' + r.bAudits.join(', ')).toEqual({ a: QUIET, b: QUIET });
});

// ── ✏ Edit, ↔ Reassign, ✕, Keep ─────────────────────────────────────────────────────────────────────────────────
test('v145-A1-06: editing or reassigning an imported-history IR record leaves the IR calendar of that past date as it was (live data)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive();
    S.irCalls.push({ id: 199001, physId: 201, date: '2026-11-26', callType: 'daily', irGroup: 'South', site: '', notes: '' });   // the regular call worked that day
    const out = { before: P.onCall(['2026-11-26'], 'South'), mayBefore: P.onCall(['2025-05-23'], 'South') };
    await P.nav('assignments');
    P.gesture(); startEditHoliday(100325); await P.wait(10);
    document.getElementById('hol-edit-notes-100325').value = 'Imported history — long weekend th-m (checked)';
    saveEditHoliday(100325);
    out.notes = S.holidays.find(h => h.id === 100325).notes;
    out.afterEdit = P.onCall(['2026-11-26'], 'South');
    out.shifts = S.irShifts.filter(s => s.date === '2026-11-26' && s.irGroup === 'South').map(s => s.physId + ':' + s.notes);
    P.reassign(100307, 200, 'block');
    out.moved = S.holidays.filter(h => h.id >= 100307 && h.id <= 100309).map(h => h.physId);
    out.afterReassign = P.onCall(['2025-05-23'], 'South');
    out.load = await P.load();
    out.afterLoad = { thanksgiving: P.onCall(['2026-11-26'], 'South'), memorial: P.onCall(['2025-05-23'], 'South') };
    return out;
  `);
  expect(r.before).toEqual({ '2026-11-26': '201:daily:' });
  expect(r.mayBefore).toEqual({ '2025-05-23': '—' });
  expect(r.notes).toBe('Imported history — long weekend th-m (checked)');   // the edit itself is saved
  expect(r.afterEdit).toEqual({ '2026-11-26': '201:daily:' });
  expect(r.shifts).toEqual([]);
  expect(r.moved).toEqual([200, 200, 200]);                                  // and so is the ↔
  expect(r.afterReassign).toEqual({ '2025-05-23': '—' });
  expect(r.afterLoad).toEqual({ thanksgiving: { '2026-11-26': '201:daily:' }, memorial: { '2025-05-23': '—' } });
});

test('v145-A1-09: editing an IR holiday row to a physician with no IR FTE is refused, and the IR call slot keeps its holder', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, ['2027-11-25'])], rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South'), sync: true });
    await P.nav('assignments');
    P.answer = () => false;
    P.gesture(); startEditHoliday(600); await P.wait(10);
    document.getElementById('hol-edit-phys-600').value = '300';
    saveEditHoliday(600);
    P.answer = null;
    return { rows: P.rows('IR-South'), onCall: P.onCall(['2027-11-25'], 'South'), asked: P.asked.slice(), audits: P.audits(/^holiday\\./) };
  `);
  expect(r.asked).toEqual(['ALERT: D300 has no IR FTE and cannot take IR holiday call.']);
  expect(r.rows).toEqual(['1:2027-11-25']);
  expect(r.onCall).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect(r.audits).toEqual([]);
});

test('v145-A1-10: saving the edit form of a holiday row with nothing changed writes no holiday.edit audit entry and no undo step', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, ['2027-11-25'])], rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South'), sync: true });
    await P.nav('assignments');
    const a0 = S.auditLog.length, u0 = _undoStack.length;
    P.gesture(); startEditHoliday(600); await P.wait(10); saveEditHoliday(600);
    const out = { audits: S.auditLog.slice(a0).map(a => a.action), undo: _undoStack.length - u0, onCall: P.onCall(['2027-11-25'], 'South'), open: _editingHolId };
    // a notes edit is still saved and audited
    P.gesture(); startEditHoliday(600); await P.wait(10);
    document.getElementById('hol-edit-notes-600').value = 'swapped with S2 by phone';
    saveEditHoliday(600);
    out.audits2 = S.auditLog.slice(a0).map(a => a.action); out.notes = S.holidays.find(h => h.id === 600).notes;
    out.onCall2 = P.onCall(['2027-11-25'], 'South');
    return out;
  `);
  expect(r.onCall).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect({ audits: r.audits, undo: r.undo, open: r.open }).toEqual({ audits: [], undo: 0, open: null });
  expect(r.audits2).toEqual(['holiday.edit']);
  expect(r.notes).toBe('swapped with S2 by phone');
  expect(r.onCall2).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
});

test('v145-A2-01: ✕ on a holiday block deletes only the holder the dialog named — when another device reassigned the block while the dialog was open, nothing is deleted and the new holder keeps it', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive();
    const A0 = persisted();
    await P.nav('assignments');
    P.reassign(100399, 207, 'block');                               // device B: ↔ P206's Christmas Day 2026 block → P207
    const B = persisted();
    await P.load(d => Object.assign(d, A0));                              // this device still has the old state
    _undoStack = []; S.auditLog = []; P.toasts.length = 0;
    const out = { before: P.onCall(['2026-12-25'], 'South') };
    _rsConfirm = async o => {                                       // the ✕ dialog is open when B's save arrives
      P.asked.push(T(String(o.bodyHtml).replace(/<[^>]+>/g, ' '))); _holScopePick = 'block';
      out.applied = await P.load(d => Object.assign(d, B));
      return true;
    };
    P.gesture(); await deleteHoliday(100399); await P.wait(20);
    out.asked = P.asked.slice();
    out.rows207 = P.rows('IR-South').filter(x => x.startsWith('207:2026-12'));
    out.onCall = P.onCall(['2026-12-25'], 'South');
    out.deleted = P.audits(/^holiday\\.delete$/);
    out.toasts = P.toasts.slice();
    // with nothing changed meanwhile, ✕ deletes the block it named
    _rsConfirm = async o => { _holScopePick = 'block'; return true; };
    P.gesture(); await deleteHoliday(100399); await P.wait(20);
    out.rows207b = P.rows('IR-South').filter(x => x.startsWith('207:2026-12'));
    return out;
  `);
  expect(r.before).toEqual({ '2026-12-25': '206:weekend:HOLIDAY' });
  expect(r.asked[0]).toContain('P206, T · Christmas Day');            // the dialog names P206
  expect({ rows207: r.rows207, onCall: r.onCall, deleted: r.deleted }).toEqual({
    rows207: ['207:2026-12-25', '207:2026-12-26', '207:2026-12-27'], onCall: { '2026-12-25': '207:weekend:HOLIDAY' }, deleted: [] });
  expect(r.toasts.join(' | ')).toContain('changed while the dialog was open');
  expect(r.rows207b).toEqual([]);
});

test('v145-A2-02: "Keep" removes only the holder its dialog named — when another device reassigned that holder\'s block while the dialog was open, nothing is removed and the new holder keeps it', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive();
    const A0 = persisted();
    await P.nav('assignments');
    P.reassign(100399, 207, 'block');                               // device B
    const B = persisted();
    await P.load(d => Object.assign(d, A0));
    _undoStack = []; S.auditLog = []; P.toasts.length = 0;
    const out = { conflicts0: slotTxt() };
    _rsConfirm = async o => { P.asked.push(T(String(o.bodyHtml).replace(/<[^>]+>/g, ' '))); await P.load(d => Object.assign(d, B)); return true; };
    P.gesture(); await holConflictKeep('South', 'weekend', '2026-12-25', 205); await P.wait(20);
    out.asked = P.asked.slice();
    out.rows207 = P.rows('IR-South').filter(x => x.startsWith('207:2026-12'));
    out.removed = P.audits(/conflictKeep/);
    out.conflicts = slotTxt();
    out.toasts = P.toasts.slice();
    return out;
  `);
  expect(r.conflicts0).toEqual(['South|weekend|2026-12-25: 205+206*']);
  expect(r.asked[0]).toContain('removes P206, T');                   // the dialog names P206
  expect(r.rows207).toEqual(['207:2026-12-25', '207:2026-12-26', '207:2026-12-27']);
  expect(r.removed).toEqual([]);
  expect(r.conflicts).toEqual(['South|weekend|2026-12-25: 205+207*']);   // still shown, for the owner to pick
  expect(r.toasts.join(' | ')).toContain('changed while the dialog was open');
});

// ── Locked months ───────────────────────────────────────────────────────────────────────────────────────────────
test('v145-A1-08: reassigning a January holiday block is refused when its IR weekend call is dated in a locked December', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    const ND = ['2028-01-01', '2028-01-02'];
    P.build({ defs: [defYf(500, "New Year's Day", 2027, ND)], rows: rowsYf(600, "New Year's Day", 2027, ND, 1, 'IR-South'), sync: true });
    S.lockedMonths = ['2027-12'];
    const out = { before: P.onCall(['2027-12-31'], 'South') };
    await P.nav('assignments');
    P.reassign(600, 2, 'block');
    out.after = P.onCall(['2027-12-31'], 'South');
    out.rows = P.rows('IR-South');
    out.toasts = P.toasts.slice();
    // ✕ and ✏ of the block are refused too
    P.toasts.length = 0; _rsConfirm = async () => true;
    await P.del(600);
    P.gesture(); startEditHoliday(601); await P.wait(10);
    document.getElementById('hol-edit-notes-601').value = 'x'; saveEditHoliday(601);
    out.rows2 = P.rows('IR-South'); out.notes = S.holidays.find(h => h.id === 601).notes; out.toasts2 = P.toasts.slice();
    return out;
  `);
  expect(r.before).toEqual({ '2027-12-31': '1:weekend:HOLIDAY' });
  expect(r.after).toEqual({ '2027-12-31': '1:weekend:HOLIDAY' });
  expect(r.rows).toEqual(['1:2028-01-01', '1:2028-01-02']);
  expect(r.toasts).toContain('🔒 2027-12 is locked. Unlock from Settings to edit.');
  expect(r.rows2).toEqual(['1:2028-01-01', '1:2028-01-02']);
  expect(r.notes).toBe('Auto-lottery (weighted)');
  expect(r.toasts2.filter(t => /2027-12 is locked/.test(t)).length).toBe(2);
});

test('v145-A1-03: Bring existing holidays in line lists a partial holder it skips because the month is locked, and does not say every holder holds the whole block', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    P.build({ defs: [defYf(500, 'Thanksgiving', 2027, TG27)],
      rows: rowsYf(600, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South').concat(rowsYf(610, 'Thanksgiving', 2027, TG27, 11, 'IR-North')), sync: true });
    S.lockedMonths = ['2027-11'];
    await P.nav('define');
    const plan = previewHolAlign();
    return { changes: plan.changes, info: plan.info.map(i => i.text), preview: T(document.getElementById('holalign-preview').textContent),
      unfilled: views('South', '2027-11-27').unfilled };
  `);
  expect(r.unfilled.join(' ')).toContain('nobody is on holiday call for Sat–Sun Nov 27–28, 2027');
  expect(r.changes).toBe(0);
  expect(r.info).toEqual([expect.stringContaining('S1, T (IR South) holds Thu Nov 25 only — Sat–Sun Nov 27–28, 2027 are in a locked month')]);
  expect(r.preview).not.toContain('every holder holds the whole block');
  expect(r.preview).toContain('Left as they are');
});

test('v145-A2-05: renaming a held holiday in a locked month is refused — its assignments and holiday IR calls there are not rewritten', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive();
    S.lockedMonths = ['2026-12'];
    const before = dec();
    await P.nav('define');
    P.editDef(97895, { add: ['2026-12-24'] });                      // adding a day is refused
    const addToast = P.toasts.slice(); P.toasts.length = 0;
    P.editDef(97895, { name: 'Christmas 2026' });
    const after = dec();
    return { addToast, toasts: P.toasts.slice(), rowsChanged: after.rows.filter(x => !before.rows.includes(x)), callsChanged: after.calls.filter(x => !before.calls.includes(x)),
      def: S.holidayDefs.find(d => d.id === 97895).name, audits: P.audits(/^holiday\\./) };
  `);
  expect(r.addToast).toContain('🔒 2026-12 is locked. Unlock from Settings to edit.');
  expect(r.toasts).toContain('🔒 2026-12 is locked. Unlock from Settings to edit.');
  expect({ def: r.def, rowsChanged: r.rowsChanged, callsChanged: r.callsChanged, audits: r.audits }).toEqual({ def: 'Christmas Day', rowsChanged: [], callsChanged: [], audits: [] });
});

test('v145-A2-06: deleting a held holiday definition in a locked month says the month is locked before asking anything, and deletes nothing', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive();
    S.lockedMonths = ['2026-12'];
    await P.nav('define');
    P.gesture(); deleteHolDef(97895); await P.wait(10);
    return { asked: P.asked.slice(), toasts: P.toasts.slice(), defStill: S.holidayDefs.some(d => d.id === 97895), rows: S.holidays.filter(h => h.name === 'Christmas Day' && h.year === 2026).length };
  `);
  expect(r.defStill).toBe(true);
  expect(r.rows).toBe(3);
  expect(r.toasts).toContain('🔒 2026-12 is locked. Unlock from Settings to edit.');
  expect(r.asked).toEqual([]);
});

// ── The draw ────────────────────────────────────────────────────────────────────────────────────────────────────
test('v145-A2-03: the holiday draw (Auto-Assign → Apply) writes nothing in a locked month — no assignment, no IR call replaced, no DR shift cleared — and says why', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive({ holNeeds: { '': { day: 2, swing: 0 } }, more: () => {
      S.drShifts.push({ id: 191000, physId: 301, date: '2026-12-31', shift: '1st', site: 'CHN', sub: '' });
      S.irCalls.push({ id: 193000, physId: 26389, date: '2026-12-25', callType: 'weekend', irGroup: 'North', site: 'CHN', notes: '' });
    } });
    S.lockedMonths = ['2026-12'];
    const before = dec();
    await P.nav('assignments');
    P.assign(26388, '2026-12-25', 'IR-North', 'Christmas Day', 2026);  // the hand path is refused
    const assignToast = P.toasts.slice();
    await P.nav('auto');
    document.getElementById('haa-year').value = '2026'; document.getElementById('haa-grp').value = 'all'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    const drawn = _holRandomPreview.map(a => a.defName + ' ' + a.group + ' ' + a.physId + ' ' + a.dates.join(','));
    const box = T(document.getElementById('haa-box').textContent);
    P.toasts.length = 0; P.gesture(); await applyHolRandom(); await P.wait(20);
    const after = dec();
    const gone = k => before[k].filter(x => !after[k].includes(x)), added = k => after[k].filter(x => !before[k].includes(x));
    return { assignToast, drawn, box, rowsAdded: added('rows'), callsGone: gone('calls'), drGone: gone('drShifts') };
  `);
  expect(r.assignToast).toContain('🔒 2026-12 is locked. Unlock from Settings to edit.');
  expect(r.drawn.filter(x => /2026-12/.test(x))).toEqual([]);
  expect(r.box).toContain('In a locked month — not drawn');
  expect({ rowsAdded: r.rowsAdded, callsGone: r.callsGone, drGone: r.drGone }).toEqual({ rowsAdded: [], callsGone: [], drGone: [] });
});

test('v145-A2-03: a month locked after the draw\'s preview is not written by Apply', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive({ holNeeds: { '': { day: 2, swing: 0 } } });
    await P.nav('auto');
    document.getElementById('haa-year').value = '2026'; document.getElementById('haa-grp').value = 'all'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    const n = _holRandomPreview.length;
    S.lockedMonths = ['2026-12'];                                   // locked here (or on another device) after the preview
    const before = dec();
    P.gesture(); await applyHolRandom(); await P.wait(20);
    return { n, box: T(document.getElementById('haa-box').textContent), same: JSON.stringify(dec()) === JSON.stringify(before) };
  `);
  expect(r.n).toBeGreaterThan(0);
  expect(r.box).toContain('locked after this preview');
  expect(r.same).toBe(true);
});

test('v145-A2-04: the holiday draw does not put two physicians on one IR call slot (or 2 + 2 DR holders on one day) when two holidays share a day (New Year\'s Eve and NY 2026)', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    // New Year's Eve 2026 not held yet (the live rows of P201 / P26392 and their calls left out)
    await buildLive({ holNeeds: { '': { day: 2, swing: 0 } }, rows: rows => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i].name === "New Year's Eve") rows.splice(i, 1); },
      more: () => { S.irCalls = S.irCalls.filter(c => !/New Year's Eve/.test(c.notes)); S.irShifts = S.irShifts.filter(s => s.date !== '2026-12-31'); } });
    const out = { conflicts0: slotTxt() };
    await P.nav('auto');
    document.getElementById('haa-year').value = '2026'; document.getElementById('haa-grp').value = 'all'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    out.drawn = _holRandomPreview.filter(a => a.dates.includes('2026-12-31')).map(a => a.defName + ' ' + a.group);
    out.box = T(document.getElementById('haa-box').textContent);
    P.gesture(); await applyHolRandom(); await P.wait(20);
    out.conflicts = slotTxt();
    out.dr31 = S.holidays.filter(h => h.group === 'DR' && h.date === '2026-12-31').map(h => h.physId + ':' + h.name);
    out.check = P.check();
    out.load = await P.load();
    return out;
  `);
  expect(r.conflicts0).toEqual(['South|weekend|2026-12-25: 205+206*']);   // the live one only
  // one of the two holidays is drawn per pool on Dec 31; the other is "drawn in this run" through it
  expect(r.drawn.filter(x => / IR-North$/.test(x)).length).toBe(1);
  expect(r.drawn.filter(x => / IR-South$/.test(x)).length).toBe(1);
  expect(r.box).toContain('is drawn in this run for');
  expect(r.check).toEqual([]);
  expect(r.conflicts).toEqual(['South|weekend|2026-12-25: 205+206*']);
  expect(r.dr31.length).toBe(2);                                      // Holiday Call Needs: 2
  expect(r.load).toEqual(QUIET);
});

test('v145-A2-08: a holiday given a pool\'s slot after that pool\'s regular call was built — the drawn holder\'s Fri→Mon holiday call takes the regular call of the holiday Monday too, and says so', async ({ page }) => {
  test.setTimeout(120000);
  await bootA1(page);
  const r = await run(page, `
    await buildLive({ phys: (L, base) => {
      L.push(Object.assign({}, base, { id: 500, last: 'W500', role: 'IR', drFte: 0, irFte: 0, irGroup: 'North', irSitePrim: 'Riverview', irCallFte: [{ group: 'Western', fte: 1, from: '2027-01-01', to: '' }] }));
      L.push(Object.assign({}, base, { id: 501, last: 'W501', role: 'IR', drFte: 0, irFte: 1, irGroup: 'Western', irSitePrim: 'Riverview' }));
    }, more: () => {
      S.irCalls.push({ id: 194000, physId: 501, date: '2027-09-03', callType: 'weekend', irGroup: 'Western', site: 'Riverview', notes: 'Auto' });
      S.irCalls.push({ id: 194001, physId: 500, date: '2027-09-06', callType: 'daily', irGroup: 'Western', site: '', notes: 'Auto' });
    } });
    delete S.cfg.irDailyOwnPool;
    const out = { regularBefore: [_irHolidayWeekend('2027-09-03', 'Western'), _irHolidayWeekday('2027-09-06', 'Western')] };
    await P.nav('define');
    P.gesture(); editHolDef(100333); document.getElementById('holdef-ir-slot-Western').value = '1'; submitHolDef();
    await P.nav('auto');
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'IR-Western'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    out.drawn = _holRandomPreview.map(a => a.defName + ' ' + a.physId);
    P.toasts.length = 0; S.auditLog = []; P.gesture(); await applyHolRandom(); await P.wait(20);
    out.toasts = P.toasts.filter(t => /regular/.test(t));
    out.replaced = P.audits(/replacedRegularCall/).length;
    out.labor = Object.entries(P.onCall(['2027-09-03', '2027-09-06'], 'Western')).map(([d, v]) => d + ' ' + v);
    out.mondayDaily = S.irCalls.filter(c => c.irGroup === 'Western' && c.date === '2027-09-06').map(c => c.physId + ':' + c.callType + ':' + c.notes);
    out.holidayDay = _irHolidayWeekday('2027-09-06', 'Western');
    out.check = P.check(); out.load = await P.load();
    return out;
  `);
  expect(r.regularBefore).toEqual([false, false]);
  expect(r.drawn.length).toBe(1);
  expect(r.labor[0]).toMatch(/^2027-09-03 50[01]:weekend:HOLIDAY$/);
  expect(r.holidayDay).toBe(true);
  expect(r.check).toEqual([]);
  expect(r.load).toEqual(QUIET);
  expect(r.mondayDaily).toEqual([]);
  expect(r.toasts.join(' | ')).toContain("W500, T's IR Western call of Mon Sep 6, 2027");
  expect(r.replaced).toBe(2);                                        // the Friday weekend record and the Monday call, both on record
});
