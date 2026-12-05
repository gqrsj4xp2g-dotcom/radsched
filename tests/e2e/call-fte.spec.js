// Call FTE by call group and dates (p.irCallFte), and weekday call within the own pool (cfg.irDailyOwnPool).
//
// A physician's IR FTE (p.irFte) is their DAILY-WORK FTE in their IR group (procedure shifts). Their CALL FTE
// may be set separately, by call group and date range: p.irCallFte = [{group, fte, from, to}] ('' = open).
// No rows = the call FTE is the IR FTE in the primary group, exactly as before. With rows, the rows are the
// whole call FTE: each group's fair share is split by call FTE (date-weighted), the Settings yearly maximum is
// ONE total scaled by the sum of their call FTE over the year, and a group's stage-1 members are whoever has
// call FTE there on the date.
//
// The Settings switch "Weekday call: each pool covers its own weekdays, shared by call FTE"
// (cfg.irDailyOwnPool, absent = on): weekday call is assigned only within the pools where the physician has
// call FTE that date, and each physician's weekday limit for the year is their fair share of their pools'
// weekday slots, rounded up — instead of the Settings weekday maximum. Weekend call is unchanged.
//
// Synthetic practices only. The "live-shaped" practice copies the shape of the practice's roster on
// 2026-12-03 (ids, FTEs, start dates, primary sites, call-pool lists); names are made up.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');

// ── Live-shaped practice (runs in the page) ──────────────────────────────────────────────────────────────
function buildLive(o) {
  o = o || {};
  _isRestoring = true;
  S.irGroups = ['North', 'South', 'Western'];
  S.sites = [['CHN', 'North'], ['CHE', 'North'], ['Riverview', 'North'], ['CHS', 'South'], ['STFS', 'South'], ['Fran-Western', 'Western'], ['At Home / Remote', '']]
    .map(([name, irGroup]) => ({ name, irGroup, irAnchors: [], irFillins: [] }));
  // [id, last, irFte, drFte, group, start, prim, pools]
  const roster = [
    [26386, 'Nadler', 0.75, 0, 'North', '2024-07-08', 'Riverview', ['Western', 'South']],
    [26388, 'Novak', 1, 0, 'North', '', 'CHN', ['South', 'Western']],
    [26389, 'Nash', 1, 0, 'North', '', 'CHN', ['Western', 'South']],
    [26391, 'Noble', 1, 0, 'North', '2024-04-01', 'CHE', ['Western', 'South']],
    [26392, 'Norris', 0.5, 0, 'North', '', 'CHN', ['South', 'Western']],
    [106061, 'Nguyen', 1, 0, 'North', '', '', ['Western', 'South']],
    [106062, 'Nolan', 1, 0, 'North', '', '', ['Western', 'South']],
    [200, 'Sato', 1, 0, 'South', '2025-07-05', 'CHS', []],
    [201, 'Silva', 1, 0, 'South', '2025-07-04', 'CHS', []],
    [203, 'Stone', 1, 0, 'South', '', 'STFS', []],
    [205, 'Shah', 1, 0, 'South', '', 'STFS', []],
    [206, 'Soto', 0.5, 0.5, 'South', '', 'CHS', []],
    [207, 'Sears', 0.5, 0.5, 'South', '', 'STFS', []],
    [26500, 'Sharp', 0.2, 0, 'South', '2024-12-01', 'CHS', []],
    [103840, 'Starr', 1, 0, 'South', '2027-05-01', '', []],
    [106404, 'Sloan', 1, 0, 'South', '', '', ['North', 'Western']],
    [106405, 'Snyder', 1, 0, 'South', '', '', ['North', 'Western']],
  ].filter(r => !(o.drop || []).includes(r[0]));
  S.physicians = roster.map(([id, last, irFte, drFte, irGroup, start, prim, pools]) => Object.assign({
    id, first: 'T', last, role: drFte > 0 ? 'MIXED' : 'IR', drFte, irFte, irGroup, irSitePrim: prim || null,
    drSubs: [], irSubs: [], address: '', shiftElig: { s1: true, wknd: false }, irCallBlackouts: [], siteRules: [], tbRules: [],
    dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [], irCallPools: pools.slice(),
  }, start ? { startDate: start } : {}));
  // two DR physicians (not involved in IR call)
  S.physicians.push({ id: 900, first: 'T', last: 'Dryden', role: 'DR', drFte: 1, irFte: 0, irGroup: null, drSubs: [], irSubs: [], shiftElig: { s1: true } });
  S.physicians.push({ id: 901, first: 'T', last: 'Draper', role: 'DR', drFte: 1, irFte: 0, irGroup: null, drSubs: [], irSubs: [], shiftElig: { s1: true } });
  // the six call holidays, each with its weekend; IR holiday slots for North and South
  const hol = (name, year, dates) => ({ id: 'h-' + name.replace(/\W/g, ''), name, year, dates, drSlots: 1, irSlotsByGroup: { North: 1, South: 1 } });
  S.holidayDefs = [
    hol("New Year's Day", 2026, ['2027-01-01', '2027-01-02', '2027-01-03']),
    hol('Memorial Day', 2027, ['2027-05-29', '2027-05-30', '2027-05-31']),
    hol('Independence Day', 2027, ['2027-07-03', '2027-07-04', '2027-07-05']),
    hol('Labor Day', 2027, ['2027-09-04', '2027-09-05', '2027-09-06']),
    hol('Thanksgiving', 2027, ['2027-11-25', '2027-11-26', '2027-11-27', '2027-11-28']),
    hol('Christmas', 2027, ['2027-12-24', '2027-12-25', '2027-12-26']),
    hol("New Year's Day", 2027, ['2027-12-31', '2028-01-01', '2028-01-02']),
  ];
  // vacations: four Mon–Fri weeks per IR physician, spread through the year by roster position
  S.vacations = []; let vid = 70000;
  S.physicians.filter(p => p.irFte > 0).forEach((p, i) => {
    [0, 13, 26, 39].forEach(w0 => {
      const wk = (w0 + i * 3) % 50 + 1;                                     // week 1..50
      const mon = addDays('2027-01-04', (wk - 1) * 7);
      S.vacations.push({ id: vid++, physId: p.id, start: mon, end: addDays(mon, 4), type: 'vacation' });
    });
  });
  S.irCalls = []; S.holidays = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = [];
  S.natLangRules = []; S.tumorBoards = []; S.clinics = []; S.openShifts = [];
  S.irShiftSlots = {}; S.irShiftSlotLabels = {}; S.irSlots = {};
  S.nextId = 90000;
  S.cfg = Object.assign({}, S.cfg, { irDailyMaxYr: 30, irWkndMaxYr: 7, irDailyMax: 30, irWkndMax: 7, irMax: 30 });
  if (o.ownPool !== undefined) S.cfg.irDailyOwnPool = o.ownPool;
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _repopulateIRGroupSelects === 'function') _repopulateIRGroupSelects();
}

// Preview the IR call builder (runs in the page) and summarise it.
async function previewRun(period, typ, ym) {
  nav('ir-auto', document.querySelector('.snav-item[data-pg="ir-auto"]'));
  const yr = document.getElementById('ira-yr');
  if (![...yr.options].some(o => o.value === '2027')) { const o = document.createElement('option'); o.value = '2027'; o.textContent = '2027'; yr.appendChild(o); }
  yr.value = '2027';
  document.getElementById('ira-period').value = period || 'year'; _iraTogglePeriodInputs();
  if (ym) document.getElementById('ira-mo').value = ym;
  document.getElementById('ira-type').value = typ || 'both';
  document.getElementById('ira-grp').value = 'both';
  S.iraPreview = [];
  previewIRAA._deferred = true;
  try { previewIRAA(); } finally { previewIRAA._deferred = false; }
  const pv = (S.iraPreview || []).map(a => ({ physId: a.physId, date: a.date, callType: a.callType, irGroup: a.irGroup, notes: a.notes, cover: !!a._cover }));
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); };
  const r6 = x => (typeof x === 'number' && isFinite(x)) ? Math.round(x * 1e6) / 1e6 : (x === Infinity ? 'inf' : x);
  const last = previewIRAA._last || {};
  const lim = {};
  Object.entries(last.lim || {}).forEach(([id, L]) => {
    const one = K => K ? Object.fromEntries(['max', 'before', 'inP', 'after', 'pace', 'pm', 'toDate', 'can', 'ceil', 'base', 'share', 'cap', 'xB', 'xP', 'xA', 'coverOnly']
      .filter(k => K[k] !== undefined).map(k => [k, r6(K[k])])) : null;
    lim[id] = { D: one(L.D), W: one(L.W) };
  });
  const box = document.getElementById('ira-box');
  const gapNote = [...box.querySelectorAll('.note')].find(x => /unfilled slot/.test(x.textContent));
  const gapRows = gapNote && gapNote.querySelector('div') ? gapNote.querySelector('div').innerHTML.split('<br>') : [];
  const planStr = pv.map(a => [a.physId, a.date, a.callType, a.irGroup, a.notes].join('|')).join('\n');
  const openOf = Object.fromEntries(getIRGroups().map(g => [g, Object.fromEntries(['daily', 'weekend'].map(k => [k,
    _irYearSlots(k, 2027, g).filter(d => _iraMonths().includes(d.slice(0, 7)) && !pv.some(a => a.irGroup === g && a.callType === k && a.date === d)
      && !S.irCalls.some(c => c.irGroup === g && c.callType === k && c.date === d)).length]))]));
  return { n: pv.length, planHash: fnv(planStr), gaps: gapRows.length, gapHash: fnv(gapRows.join('\n')), lim, limHash: fnv(JSON.stringify(lim)),
    pools: last.pools || null, pv, openOf, text: box.textContent.replace(/\s+/g, ' ') };
}

// Everything else that sizes call by FTE (runs in the page), for the no-rows identity.
function otherNumbers() {
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); };
  const r6 = x => (typeof x === 'number' && isFinite(x)) ? Math.round(x * 1e6) / 1e6 : String(x);
  const ir = S.physicians.filter(p => p.irFte > 0);
  const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);
  const out = {
    max: ir.map(p => [p.id, _irCallMaxYear(p, 'daily', 2027), _irCallMaxYear(p, 'weekend', 2027), _irCallMaxYear(p, 'daily', 2028)].map(r6)),
    tgt: ir.map(p => [p.id, ...months.map(m => r6(irDailyTargetMonth(p, m))), ...months.map(m => r6(irWkndTargetMonth(p, m))),
      r6(irDailyTargetAdjusted(p, months.slice(0, 6))), r6(irWkndTargetAdjusted(p, months.slice(6)))]),
    grp: getIRGroups().map(g => [g, r6(irGroupTotalFte(g)), r6(_irGroupFteOnStaff(g, months)), r6(_irGroupFteOnStaff(g, months.slice(3, 6)))]),
    hol: getIRGroups().map(g => [g, _holPoolPhysicians('IR-' + g).map(p => p.id), ...ir.map(p => r6(_holPoolFteProp(p, 'IR-' + g, 2027)))]),
    yearSlots: getIRGroups().map(g => [g, _irYearSlots('daily', 2027, g).length, _irYearSlots('weekend', 2027, g).length]),
  };
  return { out, hash: fnv(JSON.stringify(out)) };
}

// Apply the current IR call preview without the dialogs (runs in the page).
async function applyRun() {
  const c0 = window.confirm, a0 = window.alert; window.confirm = () => true; window.alert = () => {};
  try { applyIRAA(); } finally { window.confirm = c0; window.alert = a0; }
  await new Promise(r => setTimeout(r, 50));
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
}

// Rebalance → IR calls preview (runs in the page).
function rebalanceRun(period, typ) {
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); };
  nav('ir-rebalance', document.querySelector('.snav-item[data-pg="ir-rebalance"]')); renderIRRebalancePrep();
  const ys = document.getElementById('irr-yr'); if (![...ys.options].some(o => o.value === '2027')) { const o = document.createElement('option'); o.value = '2027'; o.textContent = '2027'; ys.appendChild(o); } ys.value = '2027';
  document.getElementById('irr-period').value = period || 'H1'; document.getElementById('irr-grp').value = 'both'; document.getElementById('irr-type').value = typ || 'both';
  _irrPlan = null; previewIRRebalance._deferred = true;
  try { previewIRRebalance(); } finally { previewIRRebalance._deferred = false; }
  const plan = _irrPlan || { daily: [], weekend: [] };
  const rows = [...plan.daily, ...plan.weekend].map(a => [a.physId, a.date, a.callType, a.irGroup, a.isSwap ? 1 : 0, a.constrained ? 1 : 0, a.stage2 ? 1 : 0].join('|'));
  const lim = JSON.stringify(Object.keys(plan.lim || {}).sort().map(id => [id, ['D', 'W'].map(k => { const L = plan.lim[id][k]; return L ? [Math.round(L.base * 1e6) / 1e6, Math.round(L.share * 1e6) / 1e6, String(L.max), L.outside] : null; })]));
  return { n: rows.length, hash: fnv(rows.join('\n')), limHash: fnv(lim), failed: (plan.failedD || []).length + (plan.failedW || []).length, swaps: (plan.swapsD || 0) + (plan.swapsW || 0) };
}

const FN = { build: buildLive.toString(), preview: previewRun.toString(), other: otherNumbers.toString(), apply: applyRun.toString(), rebal: rebalanceRun.toString() };
const fn = s => new Function('return ' + s)();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 3, 12));
  await openApp(page, '/index.html?e2e=call-fte');
  await launchSyntheticUser(page, 'superuser');
});

// ── (a) No rows, switch off: everything is exactly what rs-v141 gives ─────────────────────────────────────
test('no-rows identity: with no call-FTE rows and the switch off, plans, limits and shares are those of the build without call FTE', async ({ page }) => {
  test.setTimeout(240_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), on = new Function('return ' + FN.other)(),
      ap = new Function('return ' + FN.apply)(), rb = new Function('return ' + FN.rebal)();
    b({ ownPool: false });
    const year = await pv('year', 'both'), h1 = await pv('H1', 'both'), mar = await pv('month', 'both', '2027-03');
    const other = on();
    // a whole year applied, then Rebalance → IR calls for each half
    await pv('year', 'both'); await ap();
    const rH1 = rb('H1', 'both'), rH2 = rb('H2', 'both');
    const strip = x => ({ n: x.n, planHash: x.planHash, gaps: x.gaps, gapHash: x.gapHash, limHash: x.limHash, pools: x.pools, openOf: x.openOf });
    const limTable = Object.fromEntries(Object.entries(year.lim).map(([id, L]) => [id, [L.D.max, L.D.pace, L.D.pm, L.D.base, L.D.share, L.D.cap, L.W.max, L.W.pace, L.W.pm, L.W.base, L.W.share, L.W.cap]]));
    return { year: strip(year), h1: strip(h1), mar: strip(mar), limTable, other: other.hash, otherOut: other.out, rH1, rH2 };
  }, FN);
  if (process.env.CFTE_DUMP) require('fs').writeFileSync(process.env.CFTE_DUMP, JSON.stringify(r, null, 1));
  delete r.otherOut;                                  // summarised by r.other (its hash)
  expect(r).toEqual(REF_V141);
});

// ── (b) Rows by group and dates ──────────────────────────────────────────────────────────────────────────
test('rows by group and dates: North 0.5 Jan–Jun then Western 0.5 Jul–Dec — each pool only in its months, shares date-weighted, ONE yearly maximum', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({ ownPool: false });
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '2027-12-31' }];
    nv.irCallPools = [];                                   // only the rows: no cover from a preference list
    const x = await pv('year', 'both');
    const mine = x.pv.filter(a => a.physId === 26388);
    // the fair share of North's weekday slots, worked out here from the definition: slots × weight ÷ Σ weights,
    // weight = Σ over the slots of the call FTE on that date (start dates counted)
    const slots = _irYearSlots('daily', 2027, 'North');
    const w = p => p.id === 26388 ? 0.5 * slots.filter(d => d <= '2027-06-30').length : p.irFte * slots.filter(d => _physStartedBy(p, d)).length;
    const north = S.physicians.filter(p => p.irGroup === 'North' && p.irFte > 0);
    const expectNorth = slots.length * w(nv) / north.reduce((s, p) => s + w(p), 0);
    const L = (previewIRAA._last.lim || {})[26388] || {};
    return {
      northDates: mine.filter(a => a.irGroup === 'North').map(a => a.date), westDates: mine.filter(a => a.irGroup === 'Western').map(a => a.date),
      other: mine.filter(a => a.irGroup !== 'North' && a.irGroup !== 'Western').length, cover: mine.filter(a => a.cover).length,
      nD: mine.filter(a => a.callType === 'daily').length, nW: mine.filter(a => a.callType === 'weekend').length,
      maxD: _irCallMaxYear(nv, 'daily', 2027), maxW: _irCallMaxYear(nv, 'weekend', 2027), limD: L.D && L.D.max, limW: L.W && L.W.max,
      baseNorth: L.D && L.D.byGroup && L.D.byGroup.North ? L.D.byGroup.North.base : null, expectNorth,
      yearFte: _callFteYear(nv, 2027), weight: _callFteWeight(nv, 'North', slots), half: slots.filter(d => d <= '2027-06-30').length,
      inNorthJul: _callFteOn(nv, 'North', '2027-07-01'), inWestJun: _callFteOn(nv, 'Western', '2027-06-30'),
      summary: _callFteSummary(nv, 2027).text,
    };
  }, FN);
  expect(r.northDates.length).toBeGreaterThan(0);
  expect(r.westDates.length).toBeGreaterThan(0);
  expect(r.northDates.every(d => d <= '2027-06-30')).toBe(true);           // North only Jan–Jun …
  expect(r.westDates.every(d => d >= '2027-07-01')).toBe(true);            // … Western only Jul–Dec (a weekend call dated Fri Jun 30 would be Western's? none)
  expect(r.other).toBe(0);
  expect(r.cover).toBe(0);
  expect(r.inNorthJul).toBe(0);
  expect(r.inWestJun).toBe(0);
  expect(r.weight).toBe(0.5 * r.half);                                     // date-weighted
  expect(r.baseNorth).toBeCloseTo(r.expectNorth, 6);
  expect(r.yearFte).toBeCloseTo(0.5, 9);
  expect([r.maxD, r.maxW]).toEqual([15, 4]);                               // ONE maximum: 30 × 0.5, 7 × 0.5
  expect([r.limD, r.limW]).toEqual([15, 4]);
  expect(r.nD).toBeLessThanOrEqual(15);                                    // over both groups together
  expect(r.nW).toBeLessThanOrEqual(4);
  expect(r.summary).toBe('2027: North 0.50 (Jan–Jun) + Western 0.50 (Jul–Dec) → 0.50 call FTE · weekday maximum 15 · weekend maximum 4');
  // switch on: the weekday limit is the rounded-up fair share of both pools' weekdays, and both pools get their part
  const on = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({ ownPool: true });
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '2027-12-31' }];
    nv.irCallPools = [];
    const x = await pv('year', 'both');
    const d = x.pv.filter(a => a.physId === 26388 && a.callType === 'daily');
    const sh = _irOwnPoolShares(2027)[26388], L = previewIRAA._last.lim[26388].D;
    // the one limit is the date-by-date share of both pools; inside a pool the build splits that pool's slots by its
    // fair share (_irFairShares), so the cap per pool is the build's own (L.byGroup.North.cap), not a split of the limit
    return { north: d.filter(a => a.irGroup === 'North').map(a => a.date), west: d.filter(a => a.irGroup === 'Western').map(a => a.date),
      limit: _irOwnPoolLimit(nv, 2027), shares: sh, northShareCap: L.byGroup.North.cap, westSlotsH2: _irYearSlots('daily', 2027, 'Western').filter(x => x >= '2027-07-01').length,
      westSlots: _irYearSlots('daily', 2027, 'Western').length };
  }, FN);
  expect(on.north.length).toBeGreaterThan(0);
  expect(on.west.length).toBeGreaterThan(0);
  expect(on.north.every(d => d <= '2027-06-30') && on.west.every(d => d >= '2027-07-01')).toBe(true);
  expect(on.limit).toBe(Math.ceil(on.shares.byGroup.North + on.shares.byGroup.Western - 1e-9));
  expect(on.north.length + on.west.length).toBeLessThanOrEqual(on.limit);
  expect(on.north.length).toBeLessThanOrEqual(on.northShareCap);
  // date by date: Western only counts from July — and Western has 0.5 call FTE in all, so it is held to the Settings
  // weekday maximum (30) by that call FTE (rs-v147, the owner's rule for a thin pool): 0.5 × 30 for the part of the year
  expect(on.shares.byGroup.Western).toBeCloseTo(0.5 * 30 * on.westSlotsH2 / on.westSlots, 9);
  expect(on.west.length).toBeLessThanOrEqual(Math.ceil(0.5 * 30 * on.westSlotsH2 / on.westSlots - 1e-9));
});

test('Rebalance → IR calls follows the rows: each pool only in its months, one maximum over both', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)(), rb = new Function('return ' + FN.rebal)();
    b({ ownPool: false });
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '2027-12-31' }];
    nv.irCallPools = [];
    await pv('year', 'both'); await ap();
    const out = {};
    for (const h of ['H1', 'H2']) {
      rb(h, 'both');
      const rows = [...(_irrPlan.daily || []), ...(_irrPlan.weekend || [])].filter(a => a.physId === 26388);
      const kept = S.irCalls.filter(c => c.physId === 26388 && !rows.some(a => a.date === c.date && a.irGroup === c.irGroup && a.callType === c.callType));
      out[h] = { north: rows.filter(a => a.irGroup === 'North').map(a => a.date), west: rows.filter(a => a.irGroup === 'Western').map(a => a.date),
        other: rows.filter(a => a.irGroup !== 'North' && a.irGroup !== 'Western').length, maxD: _irrPlan.lim[26388] && _irrPlan.lim[26388].D ? _irrPlan.lim[26388].D.max : null };
    }
    return out;
  }, FN);
  expect(r.H1.west.length).toBe(0);
  expect(r.H1.north.every(d => d <= '2027-06-30')).toBe(true);
  expect(r.H2.north.length).toBe(0);
  expect(r.H2.west.length).toBeGreaterThan(0);
  expect(r.H2.west.every(d => d >= '2027-07-01')).toBe(true);
  expect(r.H1.other + r.H2.other).toBe(0);
  expect([r.H1.maxD, r.H2.maxD]).toEqual([15, 15]);
});

// ── (c) A pool whose only member holds a row ───────────────────────────────────────────────────────────────
test('a pool with one row-holder: the holder covers it by call FTE up to their one maximum; the rest goes to physicians who list it, as before (weekend only while the switch is on)', async ({ page }) => {
  test.setTimeout(120_000);
  const run = own => page.evaluate(async ({ FN, own }) => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({ ownPool: own });
    const ns = S.physicians.find(p => p.id === 26389);
    ns.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '', to: '' }];
    const x = await pv('year', 'both');
    const west = x.pv.filter(a => a.irGroup === 'Western');
    const listsWestern = new Set(S.physicians.filter(p => _physCallPools(p).includes('Western')).map(p => p.id));
    return {
      holderD: west.filter(a => a.physId === 26389 && a.callType === 'daily').length, holderW: west.filter(a => a.physId === 26389 && a.callType === 'weekend').length,
      holderCover: west.filter(a => a.physId === 26389 && a.cover).length,
      othersD: west.filter(a => a.physId !== 26389 && a.callType === 'daily').length, othersW: west.filter(a => a.physId !== 26389 && a.callType === 'weekend').length,
      othersAllCover: west.filter(a => a.physId !== 26389).every(a => a.cover && listsWestern.has(a.physId)),
      nsD: x.pv.filter(a => a.physId === 26389 && a.callType === 'daily').length, nsW: x.pv.filter(a => a.physId === 26389 && a.callType === 'weekend').length,
      maxD: _irCallMaxYear(ns, 'daily', 2027), maxW: _irCallMaxYear(ns, 'weekend', 2027), members: _callGroupMembers('Western', '2027-01-01', '2027-12-31').map(p => p.id),
      dailyCover: x.pv.filter(a => a.callType === 'daily' && a.cover).length,
      nsByGroup: ['North', 'Western'].map(g => x.pv.filter(a => a.physId === 26389 && a.callType === 'daily' && a.irGroup === g).length),
    };
  }, { FN, own });
  const off = await run(false), on = await run(true);
  expect(off.members).toEqual([26389]);
  for (const r of [off, on]) {
    expect(r.holderD).toBeGreaterThan(0);                // the holder takes Western call as a member (stage 1) …
    expect(r.holderW).toBeGreaterThan(0);
    expect(r.holderCover).toBe(0);                       // … not as cover
    expect(r.othersW).toBeGreaterThan(0);                // the rest of Western's weekends: physicians who list Western
    expect(r.othersAllCover).toBe(true);
    expect(r.nsW).toBeLessThanOrEqual(r.maxW);           // weekend maximum 7 × 1.0, over North and Western together
  }
  expect(off.maxD).toBe(30);
  expect(off.nsD).toBeLessThanOrEqual(30);               // switch off: one weekday maximum over both pools
  expect(off.nsByGroup[0]).toBeGreaterThan(0);           // switch off: the one maximum is shared by both pools —
  expect(off.nsByGroup[1]).toBeGreaterThan(0);           //   the pool built first (North, short) does not spend it all
  expect(off.dailyCover).toBeGreaterThan(0);             // switch off: weekday cover from the lists, as before
  expect(on.othersD).toBe(0);                            // switch on: no weekday cover from the lists
  expect(on.dailyCover).toBe(0);
  expect(on.nsW).toBe(off.nsW);                          // weekend unchanged by the switch
  expect(on.othersW).toBe(off.othersW);
});

// ── (d) The switch: weekday call within the own pool ─────────────────────────────────────────────────────
test('switch on: weekday call only in the own call-FTE pools, at most the rounded-up fair share; a short pool covers its own weekdays; weekends identical to switch off', async ({ page }) => {
  test.setTimeout(180_000);
  const run = (own, drop) => page.evaluate(async ({ FN, own, drop }) => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({ ownPool: own, drop });
    const x = await pv('year', 'both');
    const wk = x.pv.filter(a => a.callType === 'weekend').map(a => [a.physId, a.date, a.irGroup, a.notes].join('|')).join('\n');
    const byP = {}; x.pv.filter(a => a.callType === 'daily').forEach(a => { byP[a.physId] = (byP[a.physId] || 0) + 1; });
    const over = Object.entries(byP).filter(([id, n]) => n > _irOwnPoolLimit(_physById(+id), 2027)).map(([id, n]) => `${id}:${n}>${_irOwnPoolLimit(_physById(+id), 2027)}`);
    const outside = x.pv.filter(a => a.callType === 'daily' && !(_callFteOn(_physById(a.physId), a.irGroup, a.date) > 0)).length;
    const southD = x.pv.filter(a => a.callType === 'daily' && a.irGroup === 'South');
    return { wk, nW: x.pv.filter(a => a.callType === 'weekend').length, over, outside, dailyCover: x.pv.filter(a => a.callType === 'daily' && a.cover).length,
      openSouthD: x.openOf.South.daily, openNorthD: x.openOf.North.daily, southByOthers: southD.filter(a => _physById(a.physId).irGroup !== 'South').length,
      text: /weekday limit|own pool|within each pool/i.test(x.text) };
  }, { FN, own, drop });
  // the practice as it is (North short of weekday cover under the 30 maximum)
  const off = await run(false, []), on = await run(true, []);
  expect(on.wk).toBe(off.wk);                            // weekend call identical, switch on or off
  expect(on.outside).toBe(0);                            // no weekday call outside the pools they have call FTE in
  expect(on.dailyCover).toBe(0);
  expect(on.over).toEqual([]);                           // weekday count ≤ the rounded-up fair share
  expect(off.dailyCover).toBeGreaterThan(0);             // off: South volunteers covered North weekdays
  expect(on.openNorthD).toBeLessThanOrEqual(off.openNorthD);
  // South short (Sloan and Snyder gone): ~42 weekday calls per 1.0 FTE against the 30 maximum
  const offS = await run(false, [106404, 106405]), onS = await run(true, [106404, 106405]);
  expect(onS.wk).toBe(offS.wk);
  expect(onS.over).toEqual([]);
  expect(onS.outside).toBe(0);
  expect(onS.southByOthers).toBe(0);                     // South's weekdays by South
  expect(offS.openSouthD).toBeGreaterThan(15);           // off: left open at the maximum
  expect(onS.openSouthD * 4).toBeLessThan(offS.openSouthD);   // on: far fewer open
});

// ── (e) Daily work stays at home ─────────────────────────────────────────────────────────────────────────
test('weekday call in a pool other than the primary group keeps its paired procedure shift at the physician\'s own primary site and group', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)();
    b({ ownPool: true });
    const nd = S.physicians.find(p => p.id === 26386);   // primary group North, primary site Riverview
    nd.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }];
    await pv('H1', 'daily'); await ap();
    const calls = S.irCalls.filter(c => c.physId === 26386 && c.callType === 'daily');
    const shiftOf = c => S.irShifts.find(s => s.physId === 26386 && s.date === c.date && s.shift !== 'Home');
    const west = calls.filter(c => c.irGroup === 'Western');
    return { nWest: west.length, nNorth: calls.filter(c => c.irGroup === 'North').length,
      westShifts: west.map(c => { const s = shiftOf(c); return s ? s.site + '|' + s.irGroup : 'none'; }),
      notes: [...new Set(west.map(c => c.notes))] };
  }, FN);
  expect(r.nWest).toBeGreaterThan(0);
  expect(r.nNorth).toBeGreaterThan(0);
  expect([...new Set(r.westShifts)]).toEqual(['Riverview|North']);
  expect(r.notes).toEqual(['Auto']);                     // a call in a pool they have call FTE in is not cover
});

// ── (f) Settings → IR Groups: rename / remove ─────────────────────────────────────────────────────────────
test('removing an IR group with Reassign moves call-FTE rows to the new group; Clear removes them; the profile key goes when none are left', async ({ page }) => {
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    S.irGroups = ['North', 'South', 'Western', 'Eastern'];
    const p = S.physicians.find(x => x.id === 26388);
    p.irCallFte = [{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }];
    const q = S.physicians.find(x => x.id === 26389);
    q.irCallFte = [{ group: 'Eastern', fte: 1, from: '', to: '' }];
    const a0 = (S.auditLog || []).length;
    const cnt = _irGroupCascadeCount('Western').callFte;
    // the modal lists it and offers Reassign
    removeIRGroup('Western');
    const modal = document.getElementById('ir-group-remove-body').textContent.replace(/\s+/g, ' ');
    closeModal('ir-group-remove-modal');
    _doRemoveIRGroup('Western', 'reassign', 'Eastern');                  // = rename Western → Eastern
    const afterRename = JSON.parse(JSON.stringify(p.irCallFte));
    _doRemoveIRGroup('Eastern', 'strip', null);
    const afterStrip = JSON.parse(JSON.stringify(p.irCallFte || null)), qHas = q.hasOwnProperty('irCallFte');
    const audits = (S.auditLog || []).slice(a0).filter(e => e.action === 'phys.irCallFte').map(e => e.detail);
    return { cnt, modal, afterRename, afterStrip, qHas, audits };
  }, FN);
  expect(r.cnt).toBe(1);
  expect(r.modal).toContain('call FTE in it');
  expect(r.afterRename).toEqual([{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Eastern', fte: 0.5, from: '2027-07-01', to: '' }]);
  expect(r.afterStrip).toEqual([{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }]);
  expect(r.qHas).toBe(false);                            // all rows gone → the key goes (IR FTE in the primary group again)
  expect(r.audits.length).toBe(3);
  expect(r.audits[0]).toEqual({ id: 26388, from: 'North 0.5 2027-01-01–2027-06-30; Western 0.5 2027-07-01–', to: 'North 0.5 2027-01-01–2027-06-30; Eastern 0.5 2027-07-01–' });
});

test('call-FTE rows travel: physician import/export cell, the AI tool, and the load check', async ({ page }) => {
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    const p = S.physicians.find(x => x.id === 26388);
    const parsed = _callFteParseCell('north 0.5 2027-01-01..2027-06-30; Western 0.5 2027-07-01..');
    const bad = _callFteParseCell('North 0.5; Nowhere 0.5');
    const none = _callFteParseCell('none'), blank = _callFteParseCell('');
    p.irCallFte = parsed.rows;
    const cell = _callFteCell(p);
    const ai = _aiExecuteTool('update_physician', { physId: 26389, irCallFte: [{ group: 'South', fte: 0.5, from: '2027-01-01', to: '' }, { group: 'South', fte: 0.5, from: '2027-06-01', to: '' }] });
    const ai2 = _aiExecuteTool('update_physician', { physId: 26389, irCallFte: [{ group: 'South', fte: 0.5, from: '2027-01-01', to: '' }] });
    const q = JSON.parse(JSON.stringify(S.physicians.find(x => x.id === 26389)));
    const v1 = _validatePhysician({ id: 5, first: 'A', last: 'B', drFte: 0, irFte: 1, irCallFte: [{ group: 'North', fte: 0.5, from: '', to: '' }, 'junk', null, { fte: 1 }] });
    const v2 = _validatePhysician({ id: 6, first: 'A', last: 'B', drFte: 0, irFte: 1, irCallFte: [{ group: 'Gone', fte: 7, from: 'x', to: '' }] });
    return { parsed, bad, none, blank, cell, ai, ai2, q: q.irCallFte, v1: v1.fixed.irCallFte, v1i: v1.issues, v2: v2.fixed.irCallFte, v2i: v2.issues };
  }, FN);
  expect(r.parsed.errors).toEqual([]);
  expect(r.parsed.rows).toEqual([{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }]);
  expect(r.bad.rows).toBeUndefined();                    // part unreadable → the stored rows stay as they are
  expect(r.bad.errors.join(' ')).toContain('Nowhere');
  expect(r.none.rows).toEqual([]);
  expect(r.blank.rows).toBeUndefined();
  expect(r.cell).toBe('North 0.5 2027-01-01..2027-06-30; Western 0.5 2027-07-01..');
  expect(r.ai.ok).toBe(false);                           // overlapping South rows refused, nothing changed
  expect(r.ai.error).toContain('cover the same dates');
  expect(r.ai2.ok).toBe(true);
  expect(r.q).toEqual([{ group: 'South', fte: 0.5, from: '2027-01-01', to: '' }]);
  expect(r.v1).toEqual([{ group: 'North', fte: 0.5, from: '', to: '' }]);   // only rows that are not rows at all go
  expect(r.v1i.join(' ')).toContain('3 malformed row(s) removed');
  expect(r.v2).toEqual([{ group: 'Gone', fte: 7, from: 'x', to: '' }]);      // kept as stored (the helpers skip it)
  expect(r.v2i).toEqual([]);
});

// ── (g) A preview goes stale when rows or the switch change ─────────────────────────────────────────────────
test('editing call-FTE rows or the switch makes an IR call preview stale (_iraStamp)', async ({ page }) => {
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    const s0 = _iraStamp();
    const p = S.physicians.find(x => x.id === 26388);
    p.irCallFte = [{ group: 'North', fte: 1, from: '', to: '' }];
    const s1 = _iraStamp();
    p.irCallFte = [{ group: 'North', fte: 0.75, from: '', to: '' }];
    const s2 = _iraStamp();
    S.cfg.irDailyOwnPool = true;
    const s3 = _iraStamp();
    return { a: s0 !== s1, b: s1 !== s2, c: s2 !== s3, same: _iraStamp() === s3 };
  }, FN);
  expect(r).toEqual({ a: true, b: true, c: true, same: true });
});

// ── (h) Previews and renders never write S ───────────────────────────────────────────────────────────────
test('previews, summaries and the FTE screens with call-FTE rows and the switch on write nothing to S', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), rb = new Function('return ' + FN.rebal)();
    b({ ownPool: true });
    S.physicians.find(x => x.id === 26388).irCallFte = [{ group: 'North', fte: 0.5, from: '2027-01-01', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }];
    S.physicians.find(x => x.id === 26389).irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '', to: '' }];
    await new Promise(res => setTimeout(res, 50));
    const snap = () => JSON.stringify([S.physicians, S.irCalls, S.irShifts, S.cfg, S.irGroups, S.holidays]);
    await pv('year', 'both');                            // sets the controls (the helper itself resets S.iraPreview)
    await new Promise(res => setTimeout(res, 50));
    const d0 = _dirtySeq, s0 = snap();
    const run = (period, typ, ym) => {
      document.getElementById('ira-period').value = period; _iraTogglePeriodInputs();
      if (ym) document.getElementById('ira-mo').value = ym;
      document.getElementById('ira-type').value = typ;
      previewIRAA._deferred = true; try { previewIRAA(); } finally { previewIRAA._deferred = false; }
    };
    run('year', 'both'); run('H2', 'daily'); run('month', 'weekend', '2027-08');
    rb('H1', 'both');
    _callFteSummary(_physById(26388), 2027); _callFteSummary(_physById(26388), 2028, [{ group: 'South', fte: 0.5, from: '', to: '' }]);
    _callFteValidate([{ group: 'North', fte: '0.5', from: '', to: '' }]);
    _irOwnPoolSharesFor(_physById(26388), [{ group: 'South', fte: 0.5, from: '', to: '' }], 2027);
    nav('fte', document.querySelector('.snav-item[data-pg="fte"]'));
    try { renderFTE(); } catch (e) { return { err: 'renderFTE ' + e.message }; }
    try { renderFTEPeriod(); } catch (e) { return { err: 'renderFTEPeriod ' + e.message }; }
    try { renderFTECareer(); } catch (e) { return { err: 'renderFTECareer ' + e.message }; }
    renderIRRebalancePrep();
    await new Promise(res => setTimeout(res, 50));
    return { dirty: _dirtySeq - d0, same: snap() === s0, err: null };
  }, FN);
  expect(r.err).toBeNull();
  expect(r.dirty).toBe(0);
  expect(r.same).toBe(true);
});

// ── The helpers the profile uses ─────────────────────────────────────────────────────────────────────────
test('row checks and the yearly summary read in plain words', async ({ page }) => {
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: true });
    const v = _callFteValidate([
      { group: 'North', fte: '0.5', from: '2027-01-01', to: '2027-06-30' },
      { group: 'North', fte: 0.5, from: '2027-06-01', to: '' },
      { group: 'Nowhere', fte: 0.5, from: '', to: '' },
      { group: 'South', fte: 1.5, from: '2027-02-30', to: '' },
      { group: 'Western', fte: 0.25, from: '2027-09-01', to: '2027-08-01' },
    ]);
    const w = _callFteValidate([{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }]);
    const p = _physById(26392);                          // Norris, IR FTE 0.5, no rows
    const legacy = _callFteSummary(p, 2027);
    const edit = _callFteSummary(p, 2027, [{ group: 'North', fte: 0.5, from: '', to: '2027-06-30' }, { group: 'Western', fte: 0.25, from: '2027-07-01', to: '' }]);
    return { ve: v.errors, vr: v.rows, we: w.errors, ww: w.warnings, wr: w.rows, legacy: legacy.text, legacyFlag: legacy.legacy, edit: edit.text, editFlag: edit.legacy, stored: p.hasOwnProperty('irCallFte') };
  }, FN);
  expect(r.ve).toEqual([
    'Row 3: “Nowhere” is not a call group any more (Settings → IR Groups).',
    'Row 4: call FTE must be more than 0 and at most 1.',
    'Row 4: “From” is not a date.',
    'Row 5: “From” (2027-09-01) is after “To” (2027-08-01).',
    'Rows 1 and 2: two North rows cover the same dates (2027-01-01 to 2027-06-30 and 2027-06-01 to open-ended) — make them one row, or change the dates.',
  ]);
  expect(r.vr).toEqual([]);
  expect(r.we).toEqual([]);
  expect(r.ww).toEqual(['From 2027-07-01 the call FTE adds up to 1.25 (North 0.75 + Western 0.50) — more than 1.0.']);
  expect(r.wr).toEqual([{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }]);
  expect(r.legacyFlag).toBe(true);
  expect(r.legacy).toMatch(/^2027: North 0\.50 → 0\.50 call FTE · weekday limit \d+ · weekend maximum 4$/);
  expect(r.editFlag).toBe(false);
  expect(r.edit).toMatch(/^2027: North 0\.50 \(Jan–Jun\) \+ Western 0\.25 \(Jul–Dec\) → 0\.374 call FTE · weekday limit \d+ · weekend maximum 3$/);
  expect(r.stored).toBe(false);                          // a summary of edited rows does not store them
});

// ── (i) Holiday call follows call FTE (the draw and the IR call it becomes) ─────────────────────────────────
test('a holiday drawn in a call-FTE pool becomes an IR call in that pool; the primary group\'s holiday holder keeps theirs; a reload changes nothing', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    window.confirm = () => true; window.alert = () => {};
    // Novak (primary North, IR FTE 1) takes his 2027 call in Western (rows); every holiday has a Western slot.
    S.physicians.find(p => p.id === 26388).irCallFte = [{ group: 'Western', fte: 1, from: '2027-01-01', to: '2027-12-31' }];
    S.holidayDefs.forEach((h, i) => { h.id = 5000 + i; h.irSlotsByGroup = { North: 1, South: 1, Western: 1 }; });
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]'));
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]);
    await new Promise(res => setTimeout(res, 20));
    document.getElementById('haa-year').value = '2027';
    const g = document.getElementById('haa-grp');
    for (const grp of ['IR-North', 'IR-Western']) {
      if (![...g.options].some(o => o.value === grp)) { const o = document.createElement('option'); o.value = grp; o.textContent = grp; g.appendChild(o); }
      g.value = grp; document.getElementById('haa-mode').value = 'weighted';
      previewHolRandom(); await applyHolRandom(); await new Promise(res => setTimeout(res, 300));
    }
    const D = '2027-11-25';   // Thanksgiving, a Thursday: daily call
    const nh = S.holidays.find(h => h.group === 'IR-North' && h.date === D), wh = S.holidays.find(h => h.group === 'IR-Western' && h.date === D);
    const calls = S.irCalls.filter(c => c.date === D).map(c => `${c.irGroup}:${c.callType}:${c.physId}`).sort();
    const westHol = S.irCalls.filter(c => c.irGroup === 'Western' && _isHolidaySyncedCall(c)).length;
    // what a load / an update from another device runs: nothing to change
    const before = JSON.stringify([S.irCalls, S.irShifts]), d0 = _dirtySeq;
    _resyncAllHolidaysCore(); await new Promise(res => setTimeout(res, 50));
    const quiet = JSON.stringify([S.irCalls, S.irShifts]) === before && _dirtySeq === d0;
    // deleting the Western holiday assignment removes its Western call
    window._rsConfirm = async () => true;
    await deleteHoliday(wh.id);
    const westAfter = S.irCalls.filter(c => c.date === D && c.irGroup === 'Western').length;
    return { northHolder: nh && nh.physId, westernHolder: wh && wh.physId, calls, westHol, quiet, westAfter,
      northAfter: S.irCalls.filter(c => c.date === D && c.irGroup === 'North').map(c => c.physId) };
  }, FN);
  expect(r.westernHolder).toBe(26388);
  expect(r.calls).toContain('Western:daily:26388');                 // filed in Western, where the holiday is …
  expect(r.calls).toContain(`North:daily:${r.northHolder}`);        // … and North's holiday holder keeps North's call
  expect(r.westHol).toBeGreaterThan(0);
  expect(r.quiet).toBe(true);
  expect(r.westAfter).toBe(0);
  expect(r.northAfter).toEqual([r.northHolder]);
});

test('a call-FTE-only physician (IR FTE 0) holds the IR call of a holiday they are drawn for, and losing the holiday removes it', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    const q = S.physicians.find(p => p.id === 106405);
    q.irFte = 0; q.irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }]; q.irCallPools = [];
    const inPool = _holPoolPhysicians('IR-South', 2027).some(p => p.id === 106405);
    _syncHolidayToIRCall(106405, '2027-11-25', 'Thanksgiving', 'IR-South');
    const calls = S.irCalls.filter(c => c.physId === 106405 && c.date === '2027-11-25').map(c => `${c.irGroup}:${c.callType}`);
    _removeHolidayIRCall(106405, '2027-11-25', 'IR-South');
    return { inPool, calls, after: S.irCalls.filter(c => c.physId === 106405).length };
  }, FN);
  expect(r.inPool).toBe(true);
  expect(r.calls).toEqual(['South:daily']);
  expect(r.after).toBe(0);
});

// ── (j) Editing a call by hand ───────────────────────────────────────────────────────────────────────────
test('editing only the notes of a call keeps it in the pool where the holder has call FTE', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    window.confirm = () => true; window.alert = () => {};
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'Western', fte: 1, from: '2027-01-01', to: '2027-12-31' }]; nv.irCallPools = [];
    S.irCalls.push({ id: 81000, physId: 26388, date: '2027-03-09', callType: 'daily', irGroup: 'Western', site: '', notes: 'Auto' });
    S.irCalls.push({ id: 81001, physId: 26389, date: '2027-03-09', callType: 'daily', irGroup: 'North', site: '', notes: 'Auto' });
    if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    const coverBefore = _irIsCoverCall(S.irCalls.find(c => c.id === 81000));
    nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]'));
    document.getElementById('irl-mo').value = '2027-03';
    startEditIRCall(81000);
    document.getElementById('irle-notes-81000').value = 'Auto (swapped with Dr X)';
    saveEditIRCall(81000);
    const c = S.irCalls.find(x => x.id === 81000);
    return { coverBefore, group: c.irGroup, physId: c.physId, notes: c.notes, westernThatDay: S.irCalls.filter(x => x.date === '2027-03-09' && x.irGroup === 'Western').length };
  }, FN);
  expect(r.coverBefore).toBe(false);
  expect(r.notes).toBe('Auto (swapped with Dr X)');
  expect(r.group).toBe('Western');
  expect(r.physId).toBe(26388);
  expect(r.westernThatDay).toBe(1);
});

test('a call-FTE-only physician (IR FTE 0): a notes-only edit keeps them as the holder, and they are in the edit, manual-add and IR calendar lists', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({ ownPool: false });
    window.confirm = () => true; window.alert = () => {};
    const q = S.physicians.find(p => p.id === 106405);
    q.irFte = 0; q.irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }]; q.irCallPools = [];
    return pv('month', 'both', '2027-03').then(x => {
      const engineUses = x.pv.some(a => a.physId === 106405);
      S.irCalls.push({ id: 82000, physId: 106405, date: '2027-03-10', callType: 'daily', irGroup: 'South', site: '', notes: 'Auto' });
      if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
      nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]'));
      renderIRBuilder();
      const inAdd = [...document.getElementById('ird-phys').options].some(o => +o.value === 106405);
      document.getElementById('irl-mo').value = '2027-03';
      startEditIRCall(82000);
      const inEdit = [...document.getElementById('irle-phys-82000').options].some(o => +o.value === 106405 && o.selected);
      document.getElementById('irle-notes-82000').value = 'Auto (note edited)';
      saveEditIRCall(82000);
      const c = S.irCalls.find(x => x.id === 82000);
      const sel = document.getElementById('irc-phys');
      if (sel) { while (sel.options.length > 1) sel.remove(1); }
      nav('ir-cal', document.querySelector('.snav-item[data-pg="ir-cal"]'));
      const inCal = sel ? [...sel.options].some(o => +o.value === 106405) : null;
      return { engineUses, inAdd, inEdit, inCal, physId: c.physId, notes: c.notes, group: c.irGroup };
    });
  }, FN);
  expect(r.engineUses).toBe(true);
  expect(r.inAdd).toBe(true);
  expect(r.inEdit).toBe(true);
  expect(r.inCal).toBe(true);
  expect(r.notes).toBe('Auto (note edited)');
  expect(r.physId).toBe(106405);
  expect(r.group).toBe('South');
});

test('adding an IR call by hand in a pool the physician has call FTE in asks no wrong-group question; a pool they do not asks', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    const asked = []; window.confirm = m => { asked.push(m); return true; }; window.alert = () => {};
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '', to: '' }]; nv.irCallPools = [];
    nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]'));
    renderIRBuilder();
    const add = (grp, date) => {
      document.getElementById('ird-phys').value = '26388'; document.getElementById('ird-date').value = date;
      document.getElementById('ird-ctype').value = 'daily'; document.getElementById('ird-grp').value = grp;
      asked.length = 0; addIRCallManual();
      return { asked: asked.filter(m => /is in North group/.test(m)).length, made: S.irCalls.some(c => c.physId === 26388 && c.date === date && c.irGroup === grp) };
    };
    return { west: add('Western', '2027-03-09'), south: add('South', '2027-03-16') };
  }, FN);
  expect(r.west).toEqual({ asked: 0, made: true });
  expect(r.south).toEqual({ asked: 1, made: true });
});

test('a manual call for someone whose rows give no call FTE that year asks first', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    const asked = []; window.confirm = m => { asked.push(m); return false; };
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'North', fte: 1, from: '2028-01-01', to: '' }];        // call FTE only from 2028
    const a2027 = _confirmIrCallMax(nv, 'daily', '2027-03-09'), n2027 = asked.length;
    const a2028 = _confirmIrCallMax(nv, 'daily', '2028-03-09');
    const legacy = _confirmIrCallMax(S.physicians.find(p => p.id === 103840), 'daily', '2026-03-10');   // starts 2027: not asked here
    return { a2027, n2027, msg: asked[0] || '', a2028, legacy, total: asked.length };
  }, FN);
  expect(r.a2027).toBe(false);
  expect(r.n2027).toBe(1);
  expect(r.msg).toContain('has no call FTE in 2027');
  expect(r.a2028).toBe(true);
  expect(r.legacy).toBe(true);
  expect(r.total).toBe(1);
});

// ── (k) The own-pool weekday limit, date by date ─────────────────────────────────────────────────────────
test('switch on: the weekday limit counts a pool\'s slots only on dates the physician has call FTE there, and a partial build is paced by it', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: true });
    // Nash: North 0.5 in January–June, Western 0.5 from July (Western otherwise has no members).
    const p = S.physicians.find(x => x.id === 26389);
    p.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }];
    const west = _irYearSlots('daily', 2027, 'Western'), north = _irYearSlots('daily', 2027, 'North');
    const sh = _irOwnPoolShares(2027)[26389], sh6 = _irOwnPoolShares(2027, '2027-06-30')[26389];
    // the North share worked out date by date: 0.5 ÷ (North's call FTE on staff that date), Jan–Jun
    const others = S.physicians.filter(x => x.irGroup === 'North' && x.id !== 26389 && x.irFte > 0);
    const expectNorth = north.filter(d => d <= '2027-06-30').reduce((s, d) => s + 0.5 / (0.5 + others.reduce((t, x) => t + (_physStartedBy(x, d) ? x.irFte : 0), 0)), 0);
    const mx = _irGroupCallMax([p], 'daily', north, '2027-01-01', '2027-06-30', 2027, 'North')[26389], limit = _irCallMaxYear(p, 'daily', 2027);
    // Two members (Nash's rows gone): A has Western 1.0 all year; B has North 1.0 in Jan–Jun and Western 1.0 from July.
    delete p.irCallFte;
    const A = S.physicians.find(x => x.id === 106061), B = S.physicians.find(x => x.id === 106062);
    A.irCallFte = [{ group: 'Western', fte: 1, from: '', to: '' }];
    B.irCallFte = [{ group: 'North', fte: 1, from: '', to: '2027-06-30' }, { group: 'Western', fte: 1, from: '2027-07-01', to: '' }];
    const t = _irOwnPoolShares(2027);
    const wH1 = west.filter(d => d <= '2027-06-30').length, wH2 = west.length - wH1;
    return { westernShare: sh.byGroup.Western, westernSlotsWithFte: west.filter(d => d >= '2027-07-01').length, westSlots: west.length, northShare: sh.byGroup.North, expectNorth,
      limit, total: sh.total, upToJune: sh6.total, pace: mx.pace, max: mx.max,
      aWest: t[106061].byGroup.Western, bWest: t[106062].byGroup.Western, wH1, wH2 };
  }, FN);
  // Western from July, at 0.5 with nobody else: a pool with less than 1.0 call FTE in all is held to the Settings
  // weekday maximum (30) by that call FTE (rs-v147) — 0.5 × 30 × the part of the year (it was every Western weekday)
  expect(r.westernShare).toBeCloseTo(0.5 * 30 * r.westernSlotsWithFte / r.westSlots, 9);
  expect(r.northShare).toBeCloseTo(r.expectNorth, 6);
  expect(r.limit).toBe(Math.ceil(r.total - 1e-9));
  expect(r.max).toBe(r.limit);
  expect(r.upToJune).toBeCloseTo(r.northShare, 9);                         // no Western share before July
  expect(r.pace).toBe(Math.min(r.limit, Math.ceil(r.limit * r.upToJune / r.total - 1e-9)));
  expect(r.pace).toBeLessThan(r.limit);                                   // a Jan–Jun build cannot spend the Western part (from July)
  expect(r.aWest).toBeCloseTo(r.wH1 + r.wH2 / 2, 9);                       // A alone in H1, halves in H2
  expect(r.bWest).toBeCloseTo(r.wH2 / 2, 9);
});

test('switch on: a pool with less than 1.0 call FTE in all is held to the Settings weekday maximum by call FTE (the owner, 2026-12-04), and the summary says so; no maximum set → shared by that call FTE alone', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: true });
    const none = S.physicians.filter(p => _irCallPhys(p)).filter(p => _callFteSummary(p, 2027).notes.length).map(p => p.id);
    const p = S.physicians.find(x => x.id === 26389);
    p.irCallFte = [{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }];
    const s = _callFteSummary(p, 2027), west = _irYearSlots('daily', 2027, 'Western').length, sh = _irOwnPoolShares(2027)[26389];
    // half a year at 0.25: half of 0.25 × the maximum
    const half = _irOwnPoolSharesFor(p, [{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '2027-07-01', to: '' }], 2027).byGroup.Western;
    const halfDays = _irYearSlots('daily', 2027, 'Western').filter(d => d >= '2027-07-01').length;
    const full = _callFteSummary(p, 2027, [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 1, from: '', to: '' }]);
    const fullW = _irOwnPoolSharesFor(p, [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 1, from: '', to: '' }], 2027).byGroup.Western;
    const northSame = Object.fromEntries(S.physicians.filter(x => x.irGroup === 'North' && x.id !== 26389).map(x => [x.id, _irOwnPoolShares(2027)[x.id].byGroup.North]));
    // the Settings weekday maximum changed: the share follows at once (the memo key holds the maximum)
    S.cfg.irDailyMaxYr = 20;
    const w20 = _irOwnPoolShares(2027)[26389].byGroup.Western;
    // no weekday maximum: the call FTE there shares the thin days alone (as before rs-v147)
    S.cfg.irDailyMaxYr = ''; S.cfg.irDailyMax = ''; S.cfg.irMax = '';
    const noMax = _irOwnPoolShares(2027)[26389].byGroup.Western, noMaxNotes = _callFteSummary(p, 2027).notes;
    S.cfg.irDailyMaxYr = 30;
    S.cfg.irDailyOwnPool = false;
    const off = _callFteSummary(p, 2027);
    return { none, notes: s.notes, west, westShare: sh.byGroup.Western, limit: _irOwnPoolLimit(p, 2027), total: sh.total, half, halfDays,
      full: full.notes, fullW, northSame, w20, noMax, noMaxNotes, off: off.notes };
  }, FN);
  expect(r.none).toEqual([]);                                             // the practice as it is: no pool short of 1.0
  expect(r.westShare).toBeCloseTo(0.25 * 30, 9);                          // 0.25 call FTE all year → 0.25 × the maximum (30)
  expect(r.half).toBeCloseTo(0.25 * 30 * r.halfDays / r.west, 9);         // half a year → that part of it
  expect(r.limit).toBe(Math.ceil(r.total - 1e-9));
  expect(r.notes).toEqual([`2027: Western has less than 1.0 call FTE in all on ${r.west} weekdays (as little as 0.25) — on those days its weekday call is held to the Settings weekday maximum (30 a year per 1.0 call FTE), so this physician's share of Western is 8 weekday calls; the rest of those days stays open.`]);
  expect(r.full).toEqual([]);                                             // 1.0 in Western: nothing to say …
  expect(r.fullW).toBeCloseTo(r.west, 9);                                 // … and Western's weekdays are theirs, as before
  Object.values(r.northSame).forEach(v => expect(v).toBeGreaterThan(0));
  expect(r.w20).toBeCloseTo(0.25 * 20, 9);
  expect(r.noMax).toBeCloseTo(r.west, 9);                                 // no maximum set: as before
  expect(r.noMaxNotes).toEqual([`2027: Western has less than 1.0 call FTE in all on ${r.west} weekdays (as little as 0.25) — its weekday call on those days is shared by that call FTE alone (no weekday maximum is set in Settings), so this physician's share of Western is ${r.west} weekday calls.`]);
  expect(r.off).toEqual([]);                                              // switch off: the Settings maximum, nothing to say
});

test('switch on: the IR call build gives the only holder of a thin pool at most the Settings weekday maximum × their call FTE there; the rest of its weekdays stays open and is listed; North and South build as before', async ({ page }) => {
  test.setTimeout(180_000);
  const run = (rows) => page.evaluate(async ({ FN, rows }) => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({ ownPool: true });
    if (rows) S.physicians.find(x => x.id === 26389).irCallFte = rows;
    const x = await pv('year', 'daily');
    const by = (g, id) => x.pv.filter(a => a.callType === 'daily' && a.irGroup === g && (id == null || a.physId === id)).length;
    return { west: by('Western', 26389), westAll: by('Western'), westOpen: x.openOf.Western.daily, westSlots: _irYearSlots('daily', 2027, 'Western').length,
      north: by('North'), south: by('South'), nash: by('North', 26389), limit: _irOwnPoolLimit(_physById(26389), 2027),
      unf: (_scanUnfilled({ fromYM: '2027-01', months: 12 }) || []).filter(u => /Western/.test(JSON.stringify(u))).length };
  }, { FN, rows });
  const base = await run(null);
  const thin = await run([{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }]);
  expect(base.westAll).toBe(0);                                           // nobody has Western call FTE: Western weekdays open
  expect(thin.west).toBeGreaterThan(0);
  expect(thin.west).toBeLessThanOrEqual(Math.ceil(0.25 * 30));            // at most 0.25 × the maximum (before rs-v147 it took every Western weekday)
  expect(thin.westAll).toBe(thin.west);                                   // nobody else takes Western weekdays (own pool)
  expect(thin.westOpen).toBe(thin.westSlots - thin.west);                 // the rest stays open …
  expect(thin.unf).toBeGreaterThan(0);                                    // … and is listed
  expect(thin.south).toBe(base.south);                                    // South builds as before
  expect(thin.west + thin.nash).toBeLessThanOrEqual(thin.limit);
});

// rs-v147 fix stage: the thin-pool cap is per DAY, so the builders hold a holder's calls on those days to their share
// of them (_irThinCap), the reserve for a physician's other pool is their own-pool share there, and every number that
// sizes weekday call (targets, Rebalance, the notes) follows the same share.
test('switch on: a physician in a pool of 1.0 call FTE or more and a thin pool gets at most the Settings weekday maximum × their call FTE in the thin pool and their share of the other pool, whatever is already built', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    const run = async (o, rows, prefillNorth) => {
      b(o); delete S.cfg.irDailyOwnPool;                                     // as live: the switch absent = on
      const p = _physById(26389); p.irCallFte = rows;
      if (prefillNorth) {                                                    // North's weekdays already held by its other members
        const others = S.physicians.filter(x => x.irGroup === 'North' && x.id !== 26389).map(x => x.id); let k = 0, id = 300000;
        _irYearSlots('daily', 2027, 'North').forEach(d => S.irCalls.push({ id: id++, physId: others[k++ % others.length], date: d, callType: 'daily', irGroup: 'North', site: '', notes: '' }));
        _markDateIdxDirty();
      }
      const sh = _irOwnPoolShares(2027)[26389];
      const x = await pv('year', 'daily');
      const by = (g, id) => x.pv.filter(a => a.callType === 'daily' && a.irGroup === g && (id == null || a.physId === id)).length;
      return { westShare: sh.byGroup.Western, northShare: sh.byGroup.North || 0, limit: _irOwnPoolLimit(p, 2027), nashW: by('Western', 26389), nashN: by('North', 26389),
        note: _callFteSummary(p, 2027).notes[0] || '' };
    };
    const N = (n, w) => [{ group: 'North', fte: n, from: '', to: '' }, { group: 'Western', fte: w, from: '', to: '' }];
    return {
      live: await run({}, N(0.25, 0.75)),                                                        // the live-shaped roster
      small: await run({ drop: [26386, 26391, 26392, 106061, 106062] }, N(0.5, 0.5)),             // North = Novak 1.0 + Nash 0.5
      prefilled: await run({}, N(0.75, 0.25), true),                                               // North already held by the others
    };
  }, FN);
  // 0.75 Western: 0.75 × 30 = 22.5 → 23, and North gets the rest of the limit (was 24 Western, 8 North)
  expect(r.live.note).toContain('share of Western is 23 weekday calls');
  expect(r.live.nashW).toBeLessThanOrEqual(Math.ceil(r.live.westShare - 1e-9));
  expect(r.live.nashW + r.live.nashN).toBe(r.live.limit);
  // North = Novak 1.0 + Nash 0.5: shares North 68 + Western 15, limit 83 (was Western 41, North 42)
  expect(r.small.limit).toBe(83);
  expect(r.small.nashW).toBeLessThanOrEqual(Math.ceil(r.small.westShare - 1e-9));
  expect(r.small.nashN).toBeGreaterThanOrEqual(Math.floor(r.small.northShare) - 2);
  // North already held: Western 0.25 × 30 = 7.5 → 8, the rest of the limit is not spent there (was all 33)
  expect(r.prefilled.note).toContain('share of Western is 8 weekday calls; the rest of those days stays open');
  expect(r.prefilled.nashW).toBeLessThanOrEqual(Math.ceil(r.prefilled.westShare - 1e-9));
  expect(r.prefilled.nashN).toBe(0);
});

test('switch on: a pool thin in January–June and at 1.0 from July — a whole-year build holds the thin half to its share of the maximum, spread through it, and fills the 1.0 half as with no maximum; Rebalance holds it too', async ({ page }) => {
  test.setTimeout(240_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)(), rb = new Function('return ' + FN.rebal)();
    window.confirm = () => true; window.alert = () => {}; window._rsConfirm = async () => true;
    const run = async (mx) => {
      b({}); delete S.cfg.irDailyOwnPool; S.cfg.irDailyMaxYr = mx;
      _physById(26389).irCallFte = [{ group: 'Western', fte: 0.5, from: '', to: '' }];
      _physById(26388).irCallFte = [{ group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }];
      const slots = _irYearSlots('daily', 2027, 'Western'), h1 = slots.filter(d => d < '2027-07-01');
      const x = await pv('year', 'daily');
      const W = x.pv.filter(a => a.irGroup === 'Western' && a.callType === 'daily');
      const out = { h1Share: 0.5 * 30 * h1.length / slots.length, nashH1: W.filter(a => a.physId === 26389 && a.date < '2027-07-01').map(a => a.date).sort(),
        h2Open: slots.filter(d => d >= '2027-07-01' && !W.some(a => a.date === d)).length, note: _callFteSummary(_physById(26389), 2027).notes[0] || '', text: x.text };
      if (mx) { await ap(); rb('H1', 'daily'); out.rbH1 = _irrPlan.daily.filter(a => a.irGroup === 'Western' && a.physId === 26389).length; }
      return out;
    };
    return { cap: await run(30), none: await run('') };
  }, FN);
  expect(r.cap.note).toContain('held to the Settings weekday maximum (30 a year per 1.0 call FTE)');
  // H1: Western 0.5 in all → at most 0.5 × 30 × (H1 slots ÷ year slots) ≈ 7.4 → 8 (was 48), in every quarter of it
  expect(r.cap.nashH1.length).toBeGreaterThan(0);
  expect(r.cap.nashH1.length).toBeLessThanOrEqual(Math.ceil(r.cap.h1Share - 1e-9));
  expect(r.cap.nashH1.some(d => d >= '2027-04-01')).toBe(true);
  expect(r.cap.nashH1.some(d => d < '2027-03-01')).toBe(true);
  // H2: Western at 1.0, shared by call FTE as before — as many open as with no maximum set (was 44 against 8)
  expect(r.cap.h2Open).toBeLessThanOrEqual(r.none.h2Open + 2);
  expect(r.none.nashH1.length).toBeGreaterThan(40);                       // no maximum: the thin days are his, as before
  expect(r.cap.text).toMatch(/weekday slots? (is|are) open because Western has less than 1\.0 call FTE in all/);
  expect(r.cap.rbH1).toBeLessThanOrEqual(Math.ceil(r.cap.h1Share - 1e-9));
});

test('switch on: the weekday targets of a thin pool\'s holder (FTE Monitor, Rebalance) are their own-pool share, not every weekday of the pool', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)(), rb = new Function('return ' + FN.rebal)();
    window.confirm = () => true; window.alert = () => {}; window._rsConfirm = async () => true;
    b({}); delete S.cfg.irDailyOwnPool;
    const months = Array.from({ length: 12 }, (_, i) => '2027-' + String(i + 1).padStart(2, '0'));
    const p = _physById(26389), q = _physById(26388);
    const qBefore = months.map(m => irDailyTargetMonth(q, m));               // a North member with no thin pool
    p.irCallFte = [{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }];
    const tYear = months.reduce((s, m) => s + irDailyTargetMonth(p, m), 0);
    const shY = _irOwnPoolShares(2027)[26389].total;
    const shMar = _irOwnPoolShares(2027, '2027-03-31')[26389].total - _irOwnPoolShares(2027, '2027-02-28')[26389].total;
    nav('fte', document.querySelector('.snav-item[data-pg="fte"]'));
    document.getElementById('fte-mo').value = '2027-03'; renderFTE();
    const tbl = [...document.querySelectorAll('table')].find(t => /Daily Target/.test(t.textContent) && /Proc Shifts/.test(t.textContent));
    const th = [...tbl.querySelectorAll('thead th')].map(x => x.textContent.trim()), iT = th.indexOf('Daily Target');
    const row = [...tbl.querySelectorAll('tbody tr')].find(tr => /Nash/.test(tr.children[0].textContent));
    const fmTarget = +row.children[iT].textContent.trim();
    await pv('year', 'both'); await ap();
    rb('H1', 'daily');
    return { tYear, shY, shMar, fmTarget, rbBase: _irrPlan.lim[26389].D.base, shH1: _irOwnPoolShares(2027, '2027-06-30')[26389].total,
      rbW: _irrPlan.daily.filter(a => a.physId === 26389 && a.irGroup === 'Western').length, wH1: _irOwnPoolShares(2027, '2027-06-30')[26389].byGroup.Western,
      qSame: months.every((m, i) => Math.abs(irDailyTargetMonth(q, m) - qBefore[i]) < 0.6) };
  }, FN);
  expect(r.tYear).toBeCloseTo(r.shY, 6);                                  // was 233.5 against a share of 33
  expect(r.fmTarget).toBeCloseTo(r.shMar, 1);                             // was 21.4
  expect(r.rbBase).toBeCloseTo(r.shH1, 1);                                // was 115.8
  expect(r.rbW).toBeLessThanOrEqual(Math.ceil(r.wH1 - 1e-9));
  expect(r.qSame).toBe(true);                                             // North's other members: about what they were
});

test('switch on: the Auto-Assign preview and Unfilled Slots say a thin pool\'s open weekdays are held by the Settings weekday maximum', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)();
    window.confirm = () => true; window.alert = () => {}; window._rsConfirm = async () => true;
    b({}); delete S.cfg.irDailyOwnPool;
    _physById(26389).irCallFte = [{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }];
    const x = await pv('year', 'both');
    const text = document.getElementById('ira-box').innerText;
    await ap();
    document.getElementById('uf-mo').value = '2027-03'; document.getElementById('uf-range').value = '3'; document.getElementById('uf-cat').value = 'all';
    nav('unfilled', document.querySelector('.snav-item[data-pg="unfilled"]')); renderUnfilled();
    const westDaily = _UF_LAST_SCAN.filter(g => g.group === 'Western' && g.cat === 'ircall').length;
    return { text, westOpen: x.openOf.Western.daily, uf: document.getElementById('uf-summary').innerText, westDaily };
  }, FN);
  expect(r.westOpen).toBeGreaterThan(150);
  expect(r.text).toMatch(/\d+ weekday slots are open because Western has less than 1\.0 call FTE in all on those days: each holder's share of them is held to the Settings weekday maximum \(30 a year per 1\.0 call FTE\) × their call FTE there/);
  // every open Western weekday is a day the pool is held to the maximum, whatever the row's reason (rs-v148)
  expect(+r.text.match(/(\d+) weekday slots are open because Western has less than 1\.0 call FTE/)[1]).toBe(r.westOpen);
  // the year build: Nash's 33 are North 26 (his share 25.5, rounded up) + Western 7 (his share 7.5 by the maximum)
  expect(r.text).toMatch(/Western \[Nash=(held to the Settings weekday maximum in Western \(\d+ of \d+|at weekday limit \(33 of 33 in 2027\))/);
  expect(r.westDaily).toBeGreaterThan(30);
  expect(r.uf).toContain(`Western: ${r.westDaily} of the weekday calls below fall on days it has less than 1.0 call FTE in all`);
});

// Every North member's call FTE split North 0.8 / Western 0.2 of their IR FTE: North 5.0 and Western 1.25 call FTE in
// all — no pool under 1.0. The weekday limit is the SUM of the two own-pool shares rounded up once, so the reserve for
// Western, kept back while North is built, is their Western share NOT rounded up on its own (rs-v148): rounded up it left
// each of them ⌈a+b⌉ − ⌈b⌉ = ⌊a⌋ of North (32 < 32.64) and, with nobody in North to take the rest, North weekdays open.
test('switch on: a physician in two pools of 1.0 call FTE or more keeps back only their unrounded share of the pool built later, so every North weekday is filled when all of North also has Western rows (builds and Rebalance)', async ({ page }) => {
  test.setTimeout(240_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), rb = new Function('return ' + FN.rebal)();
    const NORTH = [26386, 26388, 26389, 26391, 26392, 106061, 106062];
    const setup = () => {
      b({}); delete S.cfg.irDailyOwnPool;                                    // as live: the switch absent = on
      NORTH.forEach(id => { const p = _physById(id);
        p.irCallFte = [{ group: 'North', fte: Math.round(p.irFte * 0.8 * 1000) / 1000, from: '', to: '' }, { group: 'Western', fte: Math.round(p.irFte * 0.2 * 1000) / 1000, from: '', to: '' }]; });
    };
    setup();
    const noThin = Object.values(_irOwnPoolShares(2027)).every(t => !Object.keys(t.short || {}).length);
    const year = await pv('year', 'daily');
    const cnt = id => year.pv.filter(a => a.callType === 'daily' && a.physId === id).length;
    const under = NORTH.filter(id => cnt(id) < _irOwnPoolLimit(_physById(id), 2027));
    const h1 = await pv('H1', 'daily');
    setup();                                                                 // Rebalance → IR calls, January–June, nothing on the schedule yet
    rb('H1', 'daily');
    const rbNorthOpen = _irYearSlots('daily', 2027, 'North').filter(d => d < '2027-07-01' && !_irrPlan.daily.some(a => a.irGroup === 'North' && a.date === d)).length;
    return { noThin, yearNorthOpen: year.openOf.North.daily, yearWestOpen: year.openOf.Western.daily, under, h1NorthOpen: h1.openOf.North.daily, rbNorthOpen };
  }, FN);
  expect(r.noThin).toBe(true);                                               // North 5.0, Western 1.25: no thin pool
  expect(r.under.length).toBeGreaterThan(0);                                 // North members still under their yearly limit …
  expect(r.yearWestOpen).toBe(0);
  expect(r.yearNorthOpen).toBe(0);                                           // … and North is full (rs-v147 left 3 open; rs-v146: 0)
  expect(r.h1NorthOpen).toBe(0);                                             // H1 build (rs-v147: 2 open)
  expect(r.rbNorthOpen).toBe(0);                                             // Rebalance H1 (rs-v147: 2 open)
});

// Nash North 0.75 + Western 0.25 (Western thin), H1: he holds every Western call the rule allows him, so every open
// Western weekday is open by the thin-pool rule — the preview says so for all of them, and his reason on each row is
// that rule, not the back-to-back / vacation / call elsewhere that also stands in the way some days.
test('switch on: the Auto-Assign preview counts every open weekday of a thin pool as held by the Settings weekday maximum, as Unfilled Slots does, and gives that reason for a holder at their share', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)();
    window.confirm = () => true; window.alert = () => {}; window._rsConfirm = async () => true;
    b({}); delete S.cfg.irDailyOwnPool;
    _physById(26389).irCallFte = [{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }];
    const x = await pv('H1', 'daily');
    const T = ((((previewIRAA._last.lim[26389] || {}).D || {}).byGroup || {}).Western || {}).thin || {};
    const text = document.getElementById('ira-box').innerText;
    const m = text.match(/(\d+) weekday slots? (?:is|are) open because Western has less than 1\.0 call FTE/);
    const other = (x.text.match(/\d{4}-\d\d-\d\d Western \[Nash=(back-to-back|vacation|already on daily call)[^\]]*\]/g) || []).length;
    await ap();
    document.getElementById('uf-mo').value = '2027-01'; document.getElementById('uf-range').value = '6'; document.getElementById('uf-cat').value = 'all';
    nav('unfilled', document.querySelector('.snav-item[data-pg="unfilled"]')); renderUnfilled();
    const u = document.getElementById('uf-summary').innerText.match(/Western: (\d+) of the weekday calls below fall on days it has less than 1\.0 call FTE/);
    return { n: T.n, pm: T.pm, westOpen: x.openOf.Western.daily, note: m ? +m[1] : null, other, uf: u ? +u[1] : null };
  }, FN);
  expect(r.n).toBe(r.pm);                                                    // Nash holds every Western call the rule allows him
  expect(r.uf).toBe(r.westOpen);                                             // Unfilled: every open Western weekday is a held day
  expect(r.note).toBe(r.uf);                                                 // preview = Unfilled Slots (rs-v147: 54 of 99)
  expect(r.other).toBe(0);                                                   // Nash at his share: no row reads back-to-back / vacation / on call
});

// Rebalance with a thin pool: the Western weekdays it leaves open (nobody holds them) are said to be held by the
// Settings weekday maximum, as the Auto-Assign preview and Unfilled Slots say it.
test('switch on: Rebalance says a thin pool\'s open weekdays are held by the Settings weekday maximum', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), rb = new Function('return ' + FN.rebal)();
    b({}); delete S.cfg.irDailyOwnPool;
    _physById(26389).irCallFte = [{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.25, from: '', to: '' }];
    rb('H1', 'daily');
    const westOpen = _irYearSlots('daily', 2027, 'Western').filter(d => d < '2027-07-01' && !_irrPlan.daily.some(a => a.irGroup === 'Western' && a.date === d)).length;
    return { westOpen, text: document.getElementById('irr-preview').innerText };
  }, FN);
  expect(r.westOpen).toBeGreaterThan(80);
  expect(r.text).toContain(`Western: ${r.westOpen} of these are weekdays nobody holds on days it has less than 1.0 call FTE in all — each holder's share of those days is held to the Settings weekday maximum (30 a year per 1.0 call FTE) × their call FTE there, and the rest stays open.`);
  expect(r.text).toContain('date(s) left as they are (with whoever holds them now, or open)');
});

test('switch on: the thin-pool note says "held" only where the Settings weekday maximum is below the call FTE\'s own split', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({}); delete S.cfg.irDailyOwnPool; S.cfg.irDailyMaxYr = 300;
    const p = _physById(26389);
    p.irCallFte = [{ group: 'North', fte: 0.25, from: '', to: '' }, { group: 'Western', fte: 0.75, from: '', to: '' }];
    return { west: _irOwnPoolShares(2027)[26389].byGroup.Western, slots: _irYearSlots('daily', 2027, 'Western').length, note: _callFteSummary(p, 2027).notes[0] || '' };
  }, FN);
  expect(r.west).toBeCloseTo(r.slots, 6);                                 // 300 ÷ 208 per 1.0 is more than 1 ÷ 0.75: every Western weekday is his
  expect(r.note).toBe(`2027: Western has less than 1.0 call FTE in all on ${r.slots} weekdays (as little as 0.75) — its weekday call on those days is shared by that call FTE alone (the Settings weekday maximum, 300 a year per 1.0 call FTE, is above that share), so this physician's share of Western is ${r.slots} weekday calls.`);
});

test('switch on: the Physicians list flags a physician with no rows whose own group is a thin pool', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({}); delete S.cfg.irDailyOwnPool;
    const w = Object.assign(JSON.parse(JSON.stringify(_physById(26392))), { id: 777, last: 'Weston', irGroup: 'Western', irFte: 0.5, irCallPools: [] });
    S.physicians.push(w);
    const out = { lim: _irOwnPoolLimit(w, 2027), profile: _callFteSummary(w, 2027).notes, list: _cfteListLine(w), other: _cfteListLine(_physById(26392)) };
    S.cfg.irDailyOwnPool = false;
    out.off = _cfteListLine(w);
    return out;
  }, FN);
  expect(r.lim).toBe(15);                                                 // 0.5 × 30
  expect(r.profile.length).toBe(1);
  expect(r.list).toContain('Western has less than 1.0 call FTE in all on');
  expect(r.list).toContain('held to the Settings weekday maximum (30 a year per 1.0 call FTE), so this physician&#39;s share of Western is 15 weekday calls; the rest of those days stays open.');
  expect(r.other).toBe('');                                               // North at its IR FTE: nothing to say
  expect(r.off).toBe('');                                                 // switch off: no weekday share, nothing to say
});

// ── (l) Rebalance with call FTE in two pools ─────────────────────────────────────────────────────────────
test('Rebalance counts a second call-FTE pool\'s calls as the physician\'s own, not as cover, and in the year count', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)(), rb = new Function('return ' + FN.rebal)();
    b({ ownPool: false });
    S.holidayDefs.forEach((h, i) => { h.id = 5000 + i; });
    const nv = S.physicians.find(p => p.id === 26388);
    nv.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'South', fte: 0.5, from: '', to: '' }]; nv.irCallPools = [];
    await pv('year', 'both'); await ap();
    rb('H1', 'both');
    const inH1 = d => d >= '2027-01-01' && d <= '2027-06-30';
    const mine = _irrPlan.daily.filter(a => a.physId === 26388);
    const year = S.irCalls.filter(c => c.physId === 26388 && c.callType === 'daily' && c.date.startsWith('2027') && !inH1(c.date) && !_isHolidaySyncedCall(c)).length + mine.length;
    const cell = id => (document.getElementById(id) || {}).textContent;
    const first = { dn: cell('irrd-dn-26388'), dy: cell('irrd-dy-26388') };
    _irrUpdateDistribution();                                              // the live table (checkboxes) counts the same way
    return { groups: [...new Set(mine.map(a => a.irGroup))].sort(), cover: mine.filter(a => a.stage2).length, n: mine.length, year,
      first, live: { dn: cell('irrd-dn-26388'), dy: cell('irrd-dy-26388') } };
  }, FN);
  expect(r.groups).toEqual(['North', 'South']);
  expect(r.cover).toBe(0);
  for (const c of [r.first, r.live]) {
    expect(c.dn).not.toMatch(/other/);
    expect(c.dn).toMatch(new RegExp('^' + r.n + '(\\D|$)'));
    expect(c.dy).toBe(`${r.year} / 30`);
  }
});

// ── (m) Remove → Reassign onto a group the physician already has rows in ─────────────────────────────────
test('Remove → Reassign onto a group the physician already has rows in merges the rows, so the profile still saves', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    window.confirm = () => true; window.alert = () => {};
    S.irGroups = ['North', 'South', 'Western', 'Eastern'];
    const nv = S.physicians.find(p => p.id === 26388), ns = S.physicians.find(p => p.id === 26389);
    nv.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '', to: '' }];
    ns.irCallFte = [{ group: 'South', fte: 0.25, from: '', to: '' }, { group: 'North', fte: 0.5, from: '', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-04-01', to: '' }];
    const on0 = d => ['North', 'Western'].reduce((s, g) => s + _callFteOn(ns, g, d), 0);
    const before = ['2027-02-01', '2027-05-01', '2027-08-01'].map(on0);
    _doRemoveIRGroup('Western', 'reassign', 'North');
    const out = { groups: getIRGroups(), nv: JSON.parse(JSON.stringify(nv.irCallFte)), ns: JSON.parse(JSON.stringify(ns.irCallFte)),
      errors: _callFteValidate(nv.irCallFte).errors.concat(_callFteValidate(ns.irCallFte).errors),
      before, after: ['2027-02-01', '2027-05-01', '2027-08-01'].map(d => _callFteOn(ns, 'North', d)) };
    editPhys(26388);
    document.getElementById('p-first').value = 'Renamed';
    _saveEditPhys(26388);
    out.first = nv.first;
    return out;
  }, FN);
  expect(r.groups).not.toContain('Western');
  expect(r.nv).toEqual([{ group: 'North', fte: 1, from: '', to: '' }]);
  expect(r.ns).toEqual([
    { group: 'South', fte: 0.25, from: '', to: '' },
    { group: 'North', fte: 0.5, from: '', to: '2027-03-31' },
    { group: 'North', fte: 1, from: '2027-04-01', to: '2027-06-30' },
    { group: 'North', fte: 0.5, from: '2027-07-01', to: '' },
  ]);
  expect(r.errors).toEqual([]);
  expect(r.after).toEqual(r.before);                                      // the same call FTE on every date
  expect(r.first).toBe('Renamed');
});

// ── (n) The FTE Monitor's call line ──────────────────────────────────────────────────────────────────────
test('FTE Monitor: the call FTE line shows only when the rows make it differ from the IR FTE', async ({ page }) => {
  const r = await page.evaluate(FN => {
    const b = new Function('return ' + FN.build)();
    b({ ownPool: false });
    const nv = S.physicians.find(p => p.id === 26388), ns = S.physicians.find(p => p.id === 26389);
    nv.irCallFte = [{ group: 'North', fte: 1, from: '', to: '' }];                        // = the IR FTE in the IR group
    ns.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '', to: '' }];
    return { same: _cfteFteCell(nv, 2027), differs: _cfteFteCell(ns, 2027), none: _cfteFteCell(S.physicians.find(p => p.id === 26391), 2027) };
  }, FN);
  expect(r.same).toBe('1');
  expect(r.none).toBe('1');
  expect(r.differs).toMatch(/^1<div[^>]*>call 1\.00<\/div>$/);
});

// ── (o) Holiday call of call-FTE pool holders: Reset All, and rows taken away ────────────────────────────
// Novak (North) has rows North 0.5 + South 0.5 and holds IR-South Thanksgiving; Snyder (South) is call-FTE only
// (IR FTE 0, rows South 1) and holds IR-South Christmas; Nash and Noble hold the North ones. The holiday draw's
// IR-South pool includes both (asserted), so the draw itself can hand them these holidays. Runs in the page.
function holidayRowsSetup() {
  window.confirm = () => true; window.alert = () => {}; window._rsConfirm = async () => true;
  const nv = _physById(26388), sn = _physById(106405);
  nv.irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'South', fte: 0.5, from: '', to: '' }];
  sn.irFte = 0; sn.irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }];
  S.holidays.push({ id: 81001, name: 'Thanksgiving', year: 2027, date: '2027-11-25', physId: 26389, group: 'IR-North', notes: 'Auto-lottery (weighted)' });
  S.holidays.push({ id: 81002, name: 'Thanksgiving', year: 2027, date: '2027-11-25', physId: 26388, group: 'IR-South', notes: 'Auto-lottery (weighted)' });
  S.holidays.push({ id: 81003, name: 'Christmas', year: 2027, date: '2027-12-24', physId: 106405, group: 'IR-South', notes: 'Auto-lottery (weighted)' });
  S.holidays.push({ id: 81004, name: 'Christmas', year: 2027, date: '2027-12-24', physId: 26391, group: 'IR-North', notes: 'Auto-lottery (weighted)' });
  S.irCalls.push({ id: 88001, physId: 26389, date: '2027-03-17', callType: 'daily', irGroup: 'North', site: '', notes: '' });   // a regular call
  _resyncAllHolidaysCore();
  return _holPoolPhysicians('IR-South', 2027).map(p => p.id);
}
FN.holRows = holidayRowsSetup.toString();
const HOL_SYNCED = ['106405|South|weekend|2027-12-24', '26388|South|daily|2027-11-25', '26389|North|daily|2027-11-25', '26391|North|weekend|2027-12-24'];

test('Reset All keeps the holiday calls of call-FTE pool holders: rows outside the IR group, and IR FTE 0', async ({ page }) => {
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), setup = new Function('return ' + FN.holRows)();
    const hc = () => S.irCalls.filter(_isHolidaySyncedCall).map(c => [c.physId, c.irGroup, c.callType, c.date].join('|')).sort();
    b({});
    const inPool = setup();
    const before = hc(), backed = _holBackedCallIds(S.irCalls).size;
    await clearIRCalls('all');
    return { inPool, before, backed, after: hc(), regularLeft: S.irCalls.filter(c => c.id === 88001).length };
  }, FN);
  expect(r.inPool).toEqual(expect.arrayContaining([26388, 106405]));
  expect(r.before).toEqual(HOL_SYNCED);
  expect(r.backed).toBe(4);                                                // every synced holiday call has its assignment behind it
  expect(r.regularLeft).toBe(0);                                           // the regular call goes
  expect(r.after).toEqual(HOL_SYNCED);                                     // the holiday calls stay
});

test('a holiday call stays in the pool its holiday names when the holder\'s call-FTE rows are removed or their IR group changes; nobody else\'s holiday call is touched', async ({ page }) => {
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), setup = new Function('return ' + FN.holRows)();
    const hc = () => S.irCalls.filter(_isHolidaySyncedCall).map(c => [c.physId, c.irGroup, c.callType, c.date].join('|')).sort();
    const load = () => { const s0 = JSON.stringify([S.irCalls, S.irShifts]), d0 = _dirtySeq; _resyncAllHolidaysCore(); return JSON.stringify([S.irCalls, S.irShifts]) === s0 && _dirtySeq === d0; };
    b({});
    setup();
    const before = hc();
    delete _physById(26388).irCallFte;               // profile: Novak's call FTE rows removed (= IR FTE 1.0 in North)
    const quiet1 = load();                           // what the next load / update from another device runs
    const after1 = hc();
    _physById(26389).irGroup = 'South';              // Nash (no rows, IR-North Thanksgiving) moves to South
    const quiet2 = load();
    const after2 = hc();
    await clearIRCalls('all');
    return { before, quiet1, after1, quiet2, after2, afterReset: hc(),
      novak1125: S.irCalls.filter(c => c.physId === 26388 && c.date === '2027-11-25').map(c => c.irGroup) };
  }, FN);
  expect(r.before).toEqual(HOL_SYNCED);
  expect(r.after1).toEqual(HOL_SYNCED);              // Novak's stays in South; Nash keeps North's
  expect(r.quiet1).toBe(true);
  expect(r.after2).toEqual(HOL_SYNCED);              // Nash's stays in North; Novak keeps South's
  expect(r.quiet2).toBe(true);
  expect(r.afterReset).toEqual(HOL_SYNCED);
  expect(r.novak1125).toEqual(['South']);            // on call once on Thanksgiving
});

// ── (p) Switch on: the FTE Distribution's weekday fair share is the share the weekday limit is made of ────────
test('switch on: the weekday fair share shown for each physician rounds up to the weekday limit shown, a start-date physician included', async ({ page }) => {
  test.setTimeout(240_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)();
    b({});
    delete S.cfg.irDailyOwnPool;                     // as live: the key is absent (= on)
    const table = () => {
      const t = [...document.querySelectorAll('#ira-box table')].find(x => /Daily \+new/.test(x.textContent));
      const th = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim());
      const iS = th.indexOf('Fair share'), iM = th.findIndex(x => / \/ max$/.test(x));
      return [...t.querySelectorAll('tbody tr')].map(tr => { const td = [...tr.children].map(x => x.textContent.trim()); return { last: td[0], shown: td[iS], max: td[iM] }; });
    };
    const rowsOf = (sh) => table().map(x => { const p = S.physicians.find(q => q.last === x.last); return Object.assign(x, { id: p.id, own: (sh[p.id] || {}).total || 0, lim: _irOwnPoolLimit(p, 2027) }); });
    await pv('year', 'both');
    const year = rowsOf(_irOwnPoolShares(2027));
    await pv('H1', 'both');
    const h1 = rowsOf(_irOwnPoolShares(2027, '2027-06-30'));
    return { year, h1 };
  }, FN);
  expect(r.year.length).toBe(17);
  for (const x of r.year) {
    expect(x.shown, x.last).toBe(x.own.toFixed(1));                         // the own-pool share of the year …
    expect(+x.max.split(' / ')[1], x.last).toBe(Math.ceil(x.own - 1e-9));   // … rounded up is the limit shown
    expect(+x.max.split(' / ')[1], x.last).toBe(x.lim);
  }
  const starr = r.year.find(x => x.id === 103840);
  expect(starr.shown).toBe('16.6');   // 16.5 before the rs-v144 holiday fixes (a weekday holiday is holiday call only for the pools it staffs)
  expect(starr.max).toBe('17 / 17');
  for (const x of r.h1) expect(x.shown, x.last).toBe(x.own.toFixed(1));      // a half-year build: the share of January–June
});

// ── (q) Switch on: the notes say weekday call stays within each pool ─────────────────────────────────────
test('switch on: Rebalance says a memberless pool\'s weekdays are open because weekday call stays within each pool', async ({ page }) => {
  test.setTimeout(240_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)(), rb = new Function('return ' + FN.rebal)();
    window.confirm = () => true; window.alert = () => {}; window._rsConfirm = async () => true;
    b({});
    delete S.cfg.irDailyOwnPool;
    await pv('year', 'both'); await ap();
    rb('H2', 'both');
    const t = (document.getElementById('irr-preview') || {}).innerText || '';
    return { west: t.split('\n').find(l => l.startsWith('Western: no members')) || '', other: t.split('\n').find(l => l.startsWith('Other pools.')) || '' };
  }, FN);
  expect(r.west).toMatch(/^Western: no members — \d+ weekday \+ \d+ weekend calls still open \(weekday: weekday call stays within each pool \(Settings: each pool covers its own weekdays\) and nobody has call FTE in it; weekend: everyone who lists it is at their maximum/);
  if (r.other) expect(r.other).toMatch(/^Other pools\. Open weekend calls .* Weekday call stays within each pool \(Settings\)\./);
});

test('switch on: the Auto-Assign preview describes the own-pool weekday rule — memberless pools, the yearly limits, other pools — and Unfilled Slots sums up a memberless pool\'s weekdays', async ({ page }) => {
  test.setTimeout(240_000);
  const r = await page.evaluate(async FN => {
    const b = new Function('return ' + FN.build)(), pv = new Function('return ' + FN.preview)(), ap = new Function('return ' + FN.apply)();
    b({});
    delete S.cfg.irDailyOwnPool;
    const box = () => document.getElementById('ira-box').innerText;
    await pv('year', 'both');
    const on = box();
    await ap();
    document.getElementById('uf-mo').value = '2027-03'; document.getElementById('uf-range').value = '3'; document.getElementById('uf-cat').value = 'all';
    nav('unfilled', document.querySelector('.snav-item[data-pg="unfilled"]')); renderUnfilled();
    const uf = { summary: document.getElementById('uf-summary').innerText, westRows: [...document.querySelectorAll('#uf-list tbody tr')].filter(tr => { const td = [...tr.children].map(x => x.textContent.trim()); return td[5] === 'Western' && /^IR call\b/.test(td[2]); }).length,
      westWknd: [...document.querySelectorAll('#uf-list tbody tr')].filter(tr => { const td = [...tr.children].map(x => x.textContent.trim()); return td[5] === 'Western' && /^IR wknd\b/.test(td[2]); }).length,
      westWkndScan: _UF_LAST_SCAN.filter(x => x.group === 'Western' && x.cat === 'irwknd').length,
      westDaily: _UF_LAST_SCAN.filter(x => x.group === 'Western' && x.cat === 'ircall').length };
    S.irCalls = [];
    S.cfg.irDailyOwnPool = false;
    await pv('year', 'both');
    return { on, off: box(), uf };
  }, FN);
  const line = (t, h) => t.split('\n').find(l => l.startsWith(h)) || '';
  expect(r.on).toContain('weekday call stays within each pool (Settings)');
  // (a) the memberless pool
  expect(line(r.on, 'Western: no members')).toContain('A pool with no members gets weekend call only from physicians who list it in their profile; its weekday call stays open while each pool covers its own weekdays (Settings).');
  expect(r.on).not.toContain('A pool with no members is covered only by physicians who list it in their profile.');
  // (b) the yearly limits, when a slot was left open at a limit
  expect(r.on).toMatch(/left open rather than assign anyone past a limit/);
  expect(r.on).toContain('or more than their limit for the year (weekday: their fair share of their pools’ weekday calls by call FTE, rounded up — Settings: each pool covers its own weekdays; weekend: the Settings maximum, 7 per 1.0 FTE per year × their FTE × the part of the year they are on staff).');
  expect(r.on).not.toMatch(/weekday calls \/ \d+ weekend per 1\.0 FTE per year/);
  // (c) other pools: weekend only
  expect(line(r.on, 'Other pools.')).toMatch(/^Other pools\. A pool's open weekend calls left after .*first\. Weekday call stays within each pool \(Settings: each pool covers its own weekdays\)\./);
  // Unfilled Slots: one line for Western's weekdays, none listed by date (the scan, and so the CSV, keeps them all)
  expect(r.uf.westDaily).toBeGreaterThan(40);
  expect(r.uf.summary).toContain(`Western: no members — ${r.uf.westDaily} weekday calls open (not listed by date below — weekday call stays within each pool (Settings: each pool covers its own weekdays) and nobody has call FTE in it; physicians who list it take weekend call only).`);
  expect(r.uf.westRows).toBe(0);
  expect(r.uf.westWknd).toBe(r.uf.westWkndScan);     // its open weekends are still listed by date: someone who lists it can take them
  // switch off: the sentences are what they were
  expect(r.off).toContain('A pool with no members is covered only by physicians who list it in their profile.');
  expect(line(r.off, 'Other pools.')).toMatch(/^Other pools\. A pool's open calls left after its own members' fair share go to the physicians who list it .* goes to first\.$/);
  if (/left open rather than assign anyone past a limit/.test(r.off)) expect(r.off).toContain('or more than the Settings maximum for the year (30 weekday / 7 weekend per 1.0 FTE per year, × their FTE × the part of the year they are on staff).');
});

// The numbers of the build WITHOUT call FTE for the live-shaped practice: rs-v141 with the rs-v144 holiday fixes
// (a weekday holiday is holiday call only for the pools it gives a slot; regular weekends exclude the group's
// holiday weekends). Checked 2026-12-04: the same probe in a worktree of rs-v141 + those fixes (no call-FTE
// code at all) gives exactly this. With no rows and the switch off, call FTE changes nothing.
const REF_V141 = {
  year: {"n":492,"planHash":"4dd28e08","gaps":10,"gapHash":"db5a14f1","limHash":"10c820f4","pools":[{"group":"North","members":7,"covered":{"daily":8,"weekend":0},"open":{"daily":8,"weekend":2},"why":{"weekend":{"maxed":2},"daily":{"maxed":8}},"listed":true},{"group":"South","members":10,"covered":{"daily":0,"weekend":0},"open":{"daily":0,"weekend":0},"why":{"weekend":{},"daily":{}},"listed":true},{"group":"Western","members":0,"covered":{"daily":0,"weekend":2},"open":{"daily":208,"weekend":51},"why":{"weekend":{"maxed":51},"daily":{"maxed":208}},"listed":true}],"openOf":{"North":{"daily":8,"weekend":2},"South":{"daily":0,"weekend":0},"Western":{"daily":208,"weekend":51}}},
  h1: {"n":251,"planHash":"87617505","gaps":3,"gapHash":"f5d26d68","limHash":"f01003b9","pools":[{"group":"North","members":7,"covered":{"daily":4,"weekend":0},"open":{"daily":3,"weekend":0},"why":{"weekend":{},"daily":{"maxed":3}},"listed":true},{"group":"South","members":10,"covered":{"daily":0,"weekend":0},"open":{"daily":0,"weekend":0},"why":{"weekend":{},"daily":{}},"listed":true},{"group":"Western","members":0,"covered":{"daily":1,"weekend":1},"open":{"daily":102,"weekend":25},"why":{"weekend":{"kept":25},"daily":{"maxed":102}},"listed":true}],"openOf":{"North":{"daily":3,"weekend":0},"South":{"daily":0,"weekend":0},"Western":{"daily":102,"weekend":25}}},
  mar: {"n":50,"planHash":"e2cacae4","gaps":0,"gapHash":"811c9dc5","limHash":"c0a2eee2","pools":[{"group":"North","members":7,"covered":{"daily":0,"weekend":0},"open":{"daily":0,"weekend":0},"why":{"weekend":{},"daily":{}},"listed":true},{"group":"South","members":10,"covered":{"daily":0,"weekend":0},"open":{"daily":0,"weekend":0},"why":{"weekend":{},"daily":{}},"listed":true},{"group":"Western","members":0,"covered":{"daily":4,"weekend":0},"open":{"daily":15,"weekend":4},"why":{"weekend":{"kept":4},"daily":{"kept":15}},"listed":true}],"openOf":{"North":{"daily":0,"weekend":0},"South":{"daily":0,"weekend":0},"Western":{"daily":15,"weekend":4}}},
  limTable: {"200":[30,30,30,25.932203,25.932203,26,7,7,7,5.874514,5.897436,6],"201":[30,30,30,25.932203,25.932203,26,7,7,7,5.874514,5.897436,6],"203":[30,30,30,25.932203,25.932203,26,7,7,7,5.874514,5.897436,6],"205":[30,30,30,25.932203,25.932203,26,7,7,7,5.874514,5.897436,6],"206":[15,15,15,12.966102,12.966102,13,4,4,4,2.937257,2.948718,3],"207":[15,15,15,12.966102,12.966102,13,4,4,4,2.937257,2.948718,3],"26386":[23,23,23,24.48,23,23,5,5,5,5.52,5,5],"26388":[30,30,30,32.64,30,30,7,7,7,7.36,7,7],"26389":[30,30,30,32.64,30,30,7,7,7,7.36,7,7],"26391":[30,30,30,32.64,30,30,7,7,7,7.36,7,7],"26392":[15,15,15,16.32,15,15,4,4,4,3.68,4,4],"26500":[6,6,6,5.186441,5.186441,6,1,1,1,1.174903,1,1],"103840":[20,20,20,17.288136,17.288136,18,5,5,5,3.703498,3.717949,4],"106061":[30,30,30,32.64,30,30,7,7,7,7.36,7,7],"106062":[30,30,30,32.64,30,30,7,7,7,7.36,7,7],"106404":[30,30,30,25.932203,25.932203,26,7,7,7,5.874514,5.897436,6],"106405":[30,30,30,25.932203,25.932203,26,7,7,7,5.874514,5.897436,6]},
  other: "b0bc3e4f",
  rH1: {"n":251,"hash":"e31a7962","limHash":"0f014031","failed":17,"swaps":13},
  rH2: {"n":241,"hash":"a0b374d6","limHash":"9313df08","failed":7,"swaps":4}
};
