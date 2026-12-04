// rs-v144, package 1 — the holiday draw and the counters treat a block as one unit.
//
//  • A1-15  Apply does nothing when a previewed pool's open slots changed since the preview (it used to remove
//           the newer holder's assignment without a word).
//  • A1-10  A pool with more than one slot is filled additively up to its slot count (it kept only the last
//           physician drawn, and drawing the second slot deleted the first holder).
//  • F02    A physician in two pools (DR FTE and IR FTE: 206, 207 on the live practice) is not drawn for DR and
//           for their IR group on overlapping or adjacent blocks — existing assignments and this preview.
//  • F09    Career balance and draw weights count one call per holder per holiday, as the Counter does.
//  • F08    Define Holidays: the DR pill measures against Settings → Holiday Call Needs.
//  • F07    Counter "All": one header per IR group; the tile counts holiday calls, not date rows.
//  • F13    Dashboard holiday card files by the Year a holiday counts under.
// Every test here fails on rs-v141.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');

// Runs in the page: window.P1 — a synthetic practice shaped like the live one (ids only).
function p1Install() {
  const clone = x => JSON.parse(JSON.stringify(x));
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const P = (window.P1 = { wait, asked: [] });
  window.confirm = m => { P.asked.push(String(m)); return true; };
  window.alert = m => { P.asked.push('ALERT: ' + String(m)); };
  _rsConfirm = async () => true;
  _notify = async () => {};
  // opts: south / north (ids of IR-only physicians), mixed (ids with 0.5 IR South + 0.5 DR, as 206 and 207),
  //       dr (number of DR physicians 301…, the first three Neuroradiology), needs, defs, rows, vac
  P.build = function (opts) {
    opts = opts || {};
    _isRestoring = true;
    const base = { first: 'T', degree: 'MD', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [],
      callDayRules: [], siteSeqRules: [], allowedSites: [], seqRules: null };
    S.irGroups = ['North', 'South', 'Western'];
    const site = (name, irGroup) => ({ name, irGroup, irAnchors: [], irFillins: [] });
    S.sites = [site('At Home / Remote', null), site('CHN', 'North'), site('CHS', 'South'), site('STFS', 'South'), site('Fran-Western', 'Western')];
    const ir = (id, grp) => Object.assign({}, base, { id, last: (grp === 'North' ? 'N' : 'S') + id, role: 'IR', drFte: 0, irFte: 1, irGroup: grp, irSitePrim: grp === 'North' ? 'CHN' : 'CHS', shiftElig: { s1: true, wknd: false } });
    const mix = id => Object.assign({}, base, { id, last: 'M' + id, role: 'MIXED', drFte: 0.5, irFte: 0.5, irGroup: 'South', irSitePrim: 'CHS', shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } });
    const drs = [];
    for (let i = 0; i < (opts.dr == null ? 0 : opts.dr); i++) drs.push(Object.assign({}, base, { id: 301 + i, last: 'D' + (301 + i), role: 'DR', drFte: 1, irFte: 0, irGroup: null,
      drSubs: i < 3 ? ['Neuroradiology'] : [], shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } }));
    S.physicians = (opts.south || [1, 2, 3]).map(id => ir(id, 'South')).concat((opts.north || [11, 12, 13]).map(id => ir(id, 'North'))).concat((opts.mixed || []).map(mix)).concat(drs);
    S.drSubs = ['Neuroradiology', 'Body MRI'];
    S.irCalls = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.natLangRules = [];
    S.vacations = clone(opts.vac || []);
    S.tumorBoards = []; S.clinics = []; S.openShifts = []; S.wkndNeeds = {};
    S.holNeeds = opts.needs || {};
    S.holidayDefs = clone(opts.defs || []);
    S.holidays = clone(opts.rows || []);
    S.cfg = Object.assign({}, S.cfg, { holidayBlockGap: opts.gap == null ? 3 : opts.gap, irDailyMaxYr: 0, irWkndMaxYr: 0, irDailyMax: 0, irMax: 0, irWkndMax: 0 });
    S.auditLog = [];
    S.nextId = 300000;
    _isRestoring = false;
    if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
    if (typeof _repopulateIRGroupSelects === 'function') _repopulateIRGroupSelects();
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0; _holRandomPreview = [];
    P.asked.length = 0;
  };
  const KEYS = ['holidayDefs', 'holidays', 'irCalls', 'irShifts', 'drShifts', 'weekendCalls'];
  P.snap = () => JSON.stringify(KEYS.map(k => S[k]));
  // what a load / an update from another device does
  P.load = function (mutate) {
    const d = {}; _PERSISTED_KEYS.forEach(k => { if (S[k.key] !== undefined) d[k.key] = clone(S[k.key]); });
    if (mutate) mutate(d);
    S._lastLocalChange = 0; S._lastSaved = new Date(); d.savedAt = new Date(Date.now() + 60000 + (P._n = (P._n || 0) + 1000)).toISOString();
    const q0 = _dirtySeq, s0 = P.snap(); _applyRemoteData(d);
    return { saves: _dirtySeq - q0, same: P.snap() === s0 };
  };
  P.nav = async tab => { nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(20); if (tab) holTab(tab); await wait(10); };
  P.draw = function (year, grp) {
    document.getElementById('haa-year').value = String(year); document.getElementById('haa-grp').value = grp || 'all'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    return _holRandomPreview.map(a => ({ name: a.defName, group: a.group, physId: a.physId }));
  };
  P.box = () => document.getElementById('haa-box').textContent.replace(/\s+/g, ' ').trim();
  P.apply = async () => { _undoLastSnapAt = 0; await applyHolRandom(); await wait(30); };
  // every date of a definition for one physician, one row per date, as the draw writes them
  P.hold = function (name, year, physId, group, extra) {
    const d = S.holidayDefs.find(x => x.name === name && x.year === year);
    _isRestoring = true;
    d.dates.forEach(date => S.holidays.push(Object.assign({ id: S.nextId++, name: d.name, year: d.year, date, physId, group, sub: '', wshift: group === 'DR' ? 'day' : undefined, notes: 'Auto-lottery (weighted)' }, extra || {})));
    _isRestoring = false; _markDateIdxDirty();
  };
  P.T = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return true;
}
const INSTALL = `(${p1Install.toString()})()`;

const TG = ['2027-11-25', '2027-11-27', '2027-11-28'];
const NY = ['2027-12-31', '2028-01-01', '2028-01-02'];
const JUL4 = ['2027-07-03', '2027-07-04', '2027-07-05'];                     // Independence Day 2027: Sat–Sun + Mon observed
const def = (id, name, dates, extra) => Object.assign({ id, name, year: 2027, dates, drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' }, extra || {});
const rowsFor = (base, name, dates, pid, grp) => dates.map((d, i) => ({ id: base + i, name, year: 2027, date: d, physId: pid, group: grp, sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' }));
const NEEDS10 = { '': { day: 4, swing: 4 }, 'Neuroradiology': { day: 1, swing: 1 } };   // the live Holiday Call Needs

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 30, 12));
  await openApp(page, '/index.html?e2e=holiday-v144-p1-draw');
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(INSTALL);
});

// ── A1-15 ─────────────────────────────────────────────────────────────────────────────────────────────────
test('A1-15: applying a draw previewed before the slot was filled — on another device, or by hand — applies nothing and says so; the newer holder keeps the holiday', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    const holders = () => [...new Set(S.holidays.map(h => h.physId))];
    // 1. another device assigns the whole block while the preview is on screen; its save arrives here
    P.build({ defs });
    await P.nav('autoassign'); P.load();
    const pv = P.draw(2027, 'IR-South');
    out.drawn = pv.length;
    const other = [1, 2, 3].find(id => id !== pv[0].physId);
    P.load(d => { rows.forEach(h => d.holidays.push(Object.assign({}, h, { physId: other }))); });
    const s0 = P.snap(), q0 = _dirtySeq;
    await P.apply();
    out.remote = { kept: holders().join() === String(other), same: P.snap() === s0, saves: _dirtySeq - q0, box: P.box(), applyShown: document.getElementById('haa-apply-wrap').style.display, preview: _holRandomPreview.length };
    // 2. the same by hand: preview, Assign the block to someone else on the Assignments tab, come back, Apply
    P.build({ defs });
    await P.nav('autoassign');
    const pv2 = P.draw(2027, 'IR-South');
    const other2 = [1, 2, 3].find(id => id !== pv2[0].physId);
    _isRestoring = true; rows.forEach(h => S.holidays.push(Object.assign({}, h, { physId: other2 }))); _isRestoring = false;
    await P.apply();
    out.byHand = { kept: holders().join() === String(other2), box: P.box() };
    // control: an unchanged preview still applies
    P.build({ defs });
    await P.nav('autoassign');
    const pv3 = P.draw(2027, 'IR-South');
    await P.apply();
    out.control = { holder: holders().join() === String(pv3[0].physId), rows: S.holidays.length };
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG, { irSlotsByGroup: { South: 1 }, drSlots: 0 })], rows: rowsFor(70, 'Thanksgiving', TG, 0, 'IR-South') });
  expect(r.drawn).toBe(1);
  // rs-v141: the other physician's three rows were removed and the drawn one held the holiday
  expect(r.remote.kept).toBe(true);
  expect(r.remote.same).toBe(true); expect(r.remote.saves).toBe(0);
  expect(r.remote.box).toMatch(/Thanksgiving \[IR South\]: this slot was assigned or changed after this preview \(by hand, or on another device\), so nothing was applied\. Run the preview again\./);
  expect(r.remote.applyShown).toBe('none'); expect(r.remote.preview).toBe(0);
  expect(r.byHand.kept).toBe(true);
  expect(r.byHand.box).toMatch(/nothing was applied/);
  expect(r.control).toEqual({ holder: true, rows: 3 });
});

// ── A1-10 ─────────────────────────────────────────────────────────────────────────────────────────────────
test('A1-10: a pool with two holiday slots is filled additively — both drawn physicians hold the holiday, an existing holder is kept, and a second draw finds nothing open', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    const holders = () => [...new Set(S.holidays.map(h => h.physId))].sort();
    // both slots open
    P.build({ defs });
    await P.nav('autoassign');
    const pv = P.draw(2027, 'IR-South');
    await P.apply();
    out.both = { drawn: pv.map(a => a.physId).sort(), holders: holders(), rowsEach: holders().map(id => S.holidays.filter(h => h.physId === id).length), next: P.draw(2027, 'IR-South').length,
      undoSteps: _undoStack.length, reload: P.load() };
    // one slot held by physician 1: the draw for the second slot keeps them
    P.build({ defs, rows });
    await P.nav('autoassign'); P.load();
    const pv2 = P.draw(2027, 'IR-South');
    await P.apply();
    out.second = { drawn: pv2.map(a => a.physId), holders: holders(), firstRows: S.holidays.filter(h => h.physId === 1).length, next: P.draw(2027, 'IR-South').length };
    await P.nav('define');
    out.pill = P.T([...document.querySelectorAll('#holdef-list .card')].map(c => c.textContent).find(t => /Thanksgiving/.test(t)));
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG, { irSlotsByGroup: { South: 2 }, drSlots: 0 })], rows: rowsFor(70, 'Thanksgiving', TG, 1, 'IR-South') });
  expect(r.both.drawn.length).toBe(2);
  expect(r.both.holders).toEqual(r.both.drawn);                              // rs-v141: only the last physician drawn
  expect(r.both.rowsEach).toEqual([3, 3]);
  expect(r.both.next).toBe(0);
  expect(r.both.undoSteps).toBe(1);                                          // one undo step for the whole apply
  expect(r.both.reload).toEqual({ saves: 0, same: true });
  expect(r.second.drawn.length).toBe(1);
  expect(r.second.holders).toEqual([1, r.second.drawn[0]].sort());           // rs-v141: physician 1's three rows were deleted
  expect(r.second.firstRows).toBe(3);
  expect(r.second.next).toBe(0);
  expect(r.pill).toContain('IR South: 2/2');
});

// ── F02 ───────────────────────────────────────────────────────────────────────────────────────────────────
test('F02: a physician with DR and IR FTE who holds a block for their IR group is not drawn for DR on that block, nor on one next to it — the DR slot is listed as a gap', async ({ page }) => {
  const r = await page.evaluate(async ({ defs }) => {
    const P = window.P1, out = {};
    const run = async gap => {
      // DR pool = 206 and 207 only; 207 is away over both holidays, so 206 is the only DR candidate
      P.build({ mixed: [206, 207], dr: 0, needs: { '': { day: 1, swing: 0 } }, defs, gap, vac: [{ id: 880001, physId: 207, start: '2027-07-01', end: '2027-07-10', type: 'Vacation' }] });
      P.hold('Independence Day', 2027, 206, 'IR-South');                     // live: 206 holds Jul 3–5 for IR South
      await P.nav('autoassign'); P.load();
      const s0 = P.snap(), q0 = _dirtySeq;
      const pv = P.draw(2027, 'DR');
      const res = { pool: _holPoolPhysicians('DR').map(p => p.id), drawn: pv.map(a => `${a.name}:${a.physId}`), box: P.box(), previewWrote: P.snap() !== s0 || _dirtySeq !== q0 };
      await P.apply();
      res.jul3 = S.holidays.filter(h => h.physId === 206 && h.date === '2027-07-03').map(h => h.group).sort();
      return res;
    };
    out.gap3 = await run(3);
    out.gap0 = await run(0);                                                 // block gap switched off: overlap is still ruled out
    return out;
  }, { defs: [def(53, 'Independence Day', JUL4), def(54, 'Practice Day', ['2027-07-08'])] });   // Thu Jul 8: three days after Mon Jul 5
  expect(r.gap3.pool).toEqual([206, 207]);
  // rs-v141: drawn = ['Independence Day:206', 'Practice Day:206'], no gap listed; after Apply 206 held Jul 3 in DR and IR South
  expect(r.gap3.drawn).toEqual([]);
  expect(r.gap3.box).toMatch(/2 gap\(s\): Independence Day \[DR General day\], Practice Day \[DR General day\]/);
  expect(r.gap3.previewWrote).toBe(false);
  expect(r.gap3.jul3).toEqual(['IR-South']);
  expect(r.gap0.drawn).toEqual(['Practice Day:206']);                        // not adjacent any more, but never the same block twice
  expect(r.gap0.box).toMatch(/1 gap\(s\): Independence Day \[DR General day\]/);
  expect(r.gap0.jul3).toEqual(['IR-South']);
});

test('F02: within one preview nobody is drawn for DR and for their IR group on the same holiday (40 seeded draws)', async ({ page }) => {
  const r = await page.evaluate(async ({ defs }) => {
    const P = window.P1;
    // IR South = 206 and 207, who are also the whole DR pool: every draw must put one of them in each pool
    P.build({ south: [], mixed: [206, 207], dr: 0, needs: { '': { day: 1, swing: 0 } }, defs });
    await P.nav('autoassign');
    let seed = 12345; const rnd0 = Math.random; Math.random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const clashes = [], sizes = new Set();
    for (let i = 0; i < 40; i++) {
      const pv = P.draw(2027, 'all').filter(a => a.group === 'DR' || a.group === 'IR-South');
      sizes.add(pv.length);
      const by = {}; pv.forEach(a => { (by[a.physId] = by[a.physId] || []).push(a.group); });
      Object.entries(by).forEach(([id, g]) => { if (g.length > 1) clashes.push(`draw ${i}: ${id} → ${g.sort().join(' + ')}`); });
    }
    Math.random = rnd0;
    return { n: clashes.length, sample: clashes.slice(0, 3), sizes: [...sizes] };
  }, { defs: [def(51, 'Thanksgiving', TG, { irSlotsByGroup: { South: 1 } })] });
  expect(r.sizes).toEqual([2]);                                              // both pools are filled in every draw …
  expect(r.sample).toEqual([]);                                              // … by two different physicians (rs-v141: about half the draws clash)
});

// ── F09 / F08 / F07 ───────────────────────────────────────────────────────────────────────────────────────
// Thanksgiving 2027 and New Year's 2027, each held by 10 DR physicians (the live needs), IR South and IR North.
async function setupHeld(page, partialDR) {
  await page.evaluate(async ({ defs, needs, partialDR }) => {
    const P = window.P1;
    P.build({ mixed: [206, 207], dr: 16, needs, defs });
    P.hold('Thanksgiving', 2027, 301, 'DR', { sub: 'Neuroradiology', wshift: 'day' });
    [304, 305].forEach(p => P.hold('Thanksgiving', 2027, p, 'DR', { wshift: 'day' }));
    if (!partialDR) {
      P.hold('Thanksgiving', 2027, 302, 'DR', { sub: 'Neuroradiology', wshift: 'swing' });
      [306, 206].forEach(p => P.hold('Thanksgiving', 2027, p, 'DR', { wshift: 'day' })); [307, 308, 309, 310].forEach(p => P.hold('Thanksgiving', 2027, p, 'DR', { wshift: 'swing' }));
      P.hold("New Year's", 2027, 303, 'DR', { sub: 'Neuroradiology', wshift: 'day' }); P.hold("New Year's", 2027, 301, 'DR', { sub: 'Neuroradiology', wshift: 'swing' });
      [311, 312, 313, 207].forEach(p => P.hold("New Year's", 2027, p, 'DR', { wshift: 'day' })); [314, 315, 316, 304].forEach(p => P.hold("New Year's", 2027, p, 'DR', { wshift: 'swing' }));
      P.hold("New Year's", 2027, 2, 'IR-South'); P.hold("New Year's", 2027, 11, 'IR-North');
    }
    P.hold('Thanksgiving', 2027, 3, 'IR-South');
    _resyncAllHolidaysCore(); _markDateIdxDirty();
  }, { defs: [def(51, 'Thanksgiving', TG), def(52, "New Year's", NY)], needs: NEEDS10, partialDR: !!partialDR });
}

test('F09: Career Balance and the draw weights count one call per holder per holiday — fair shares add up to the calls held, balances sum to zero, and the Auto-Assign tab agrees with the Counter', async ({ page }) => {
  await setupHeld(page);
  const r = await page.evaluate(async () => {
    const P = window.P1, T = P.T, out = {};
    const cd = _holCareerData('DR');
    out.held = new Set(S.holidays.filter(h => h.group === 'DR').map(h => h.physId + '|' + h.name)).size;
    out.actualSum = cd.reduce((s, d) => s + d.actTot, 0);
    out.fairSum = Math.round(cd.reduce((s, d) => s + d.fairTot, 0) * 100) / 100;
    out.balanceSum = Math.round(cd.reduce((s, d) => s + d.balance, 0) * 100) / 100 + 0;   // + 0: never −0
    out.total = _holBlockTotal('DR', 2027);
    out.irSouthTotal = _holBlockTotal('IR-South', 2027);
    await P.nav('autoassign');
    document.getElementById('haa-year').value = '2028'; document.getElementById('haa-grp').value = 'DR'; renderHolCareerTally();
    const bal = {};
    [...document.querySelectorAll('#haa-tally tbody tr')].forEach(tr => { const m = /D(\d+)|M(\d+)/.exec(tr.children[0].textContent); if (m) bal[m[1] || m[2]] = T(tr.children[tr.children.length - 2].textContent); });
    holTab('counter'); await P.wait(10);
    document.getElementById('hcg').value = 'DR'; document.getElementById('hcy').value = 'all'; renderHolCounter();
    const head = [...document.querySelectorAll('#hol-counter thead th')].map(th => T(th.textContent));
    const cnt = {};
    [...document.querySelectorAll('#hol-counter tbody tr')].forEach(tr => { const m = /D(\d+)|M(\d+)/.exec(tr.children[0].textContent); if (m) cnt[m[1] || m[2]] = T(tr.children[head.indexOf('Balance')].textContent); });
    out.pairs = ['301', '302', '303', '316', '206'].map(id => [id, bal[id], cnt[id]]);
    out.differ = Object.keys(bal).filter(id => bal[id] !== cnt[id]);
    // what it does to the 2028 draw: one holiday held vs two held
    const before = _holCareerDataBeforeYear('DR', 2028);
    const w = id => Math.round(_holLotteryWeight(before.find(d => d.p.id === id), 'DR', 'weighted', 2028) * 1000) / 1000;
    out.weights = { one302: w(302), two301: w(301) };
    return out;
  });
  expect(r.held).toBe(20); expect(r.actualSum).toBe(20);
  expect(r.total).toBe(20);                                                  // rs-v141: 2 — one per holiday however many held it
  expect(r.irSouthTotal).toBe(2);                                            // a one-slot pool counts as before
  expect(r.fairSum).toBe(20);                                                // rs-v141: 2
  expect(r.balanceSum).toBe(0);                                              // rs-v141: +18
  expect(r.differ).toEqual([]);                                              // rs-v141: D302 "+0.9" on one tab, "−0.2" on the other
  expect(r.pairs.find(p => p[0] === '302')[1]).toMatch(/^-0\.\d$/);          // one holiday of a fair share of ~1.1: slightly owed
  expect(r.weights.two301).toBeLessThan(r.weights.one302);                   // rs-v141: both on the 0.05 floor
});

test('F08: Define Holidays — in needs mode the DR pill measures against Holiday Call Needs: 3 of 10 held reads "DR: 3/10", not a green "3/1"', async ({ page }) => {
  await setupHeld(page, true);
  const r = await page.evaluate(async () => {
    const P = window.P1, T = P.T;
    await P.nav('define');
    const card = [...document.querySelectorAll('#holdef-list .card')].find(c => /Thanksgiving/.test(c.textContent));
    const pill = [...card.querySelectorAll('span')].find(s => /^DR:/.test(T(s.textContent)) && s.querySelector('strong'));
    const irS = [...card.querySelectorAll('span')].find(s => /^IR South:/.test(T(s.textContent)) && s.querySelector('strong'));
    await P.nav('autoassign');
    const lot = P.draw(2027, 'DR').filter(a => a.name === 'Thanksgiving').length;
    // the legacy flat number still rules when no needs are set
    S.holNeeds = {}; await P.nav('define');
    const card2 = [...document.querySelectorAll('#holdef-list .card')].find(c => /Thanksgiving/.test(c.textContent));
    const flat = T([...card2.querySelectorAll('span')].find(s => /^DR:/.test(T(s.textContent)) && s.querySelector('strong')).textContent);
    return { pill: T(pill.textContent), color: pill.querySelector('strong').style.color, irS: T(irS.textContent), irColor: irS.querySelector('strong').style.color, lot, flat };
  });
  expect(r.lot).toBe(7);                                                     // the draw sees 7 open DR slots …
  expect(r.pill).toBe('DR: 3/10');                                           // … and so does the pill (rs-v141: "DR: 3/1")
  expect(r.color).not.toContain('green');
  expect(r.irS).toBe('IR South: 1/1'); expect(r.irColor).toContain('green');
  expect(r.flat).toBe('DR: 3/1');
});

test('F07: Counter, Group "All" — one header per IR group, every row has as many cells as the header, and the "Total Assignments" tile counts holiday calls, not date rows', async ({ page }) => {
  await setupHeld(page);
  const r = await page.evaluate(async () => {
    const P = window.P1, T = P.T;
    await P.nav('counter');
    document.getElementById('hcg').value = 'ALL'; document.getElementById('hcy').value = '2027'; renderHolCounter();
    const head = [...document.querySelectorAll('#hol-counter thead th')].map(th => T(th.textContent));
    const rows = [...document.querySelectorAll('#hol-counter tbody tr')];
    const row = rows.find(tr => /^S3,/.test(T(tr.children[0].textContent)));  // IR South: Thanksgiving 2027 = 1 holiday call
    const cells = [...row.children].map(td => T(td.textContent));
    const widths = [...new Set(rows.map(tr => tr.children.length))];
    document.getElementById('hcg').value = 'IR-South'; renderHolCounter();
    const tile = +T([...document.querySelectorAll('#hol-counter .met')].find(m => /Total Assignments/.test(m.textContent)).querySelector('.met-val').textContent);
    const h2 = [...document.querySelectorAll('#hol-counter thead th')].map(th => T(th.textContent));
    const sum = [...document.querySelectorAll('#hol-counter tbody tr')].reduce((n, tr) => n + (+T(tr.children[h2.indexOf('Total')].textContent) || 0), 0);
    return { head, cells: cells.slice(0, head.indexOf('Total') + 1), widths, underTotal: cells[head.indexOf('Total')], underSouth: cells[head.indexOf('IR South')], tile, sum, dateRows: S.holidays.filter(h => h.group === 'IR-South').length };
  });
  expect(r.head).toEqual(['Physician', 'DR', 'IR North', 'IR South', 'IR Western', 'Total', 'Holiday Breakdown']);   // rs-v141: DR, IR N, IR S
  expect(r.widths).toEqual([r.head.length]);                                 // rs-v141: 7 cells under 6 headers
  expect(r.cells).toEqual(['S3, T', '0', '0', '1', '0', '1']);
  expect(r.underSouth).toBe('1'); expect(r.underTotal).toBe('1');             // rs-v141: "Total" showed Western's 0
  expect(r.dateRows).toBe(6);
  expect(r.sum).toBe(2);
  expect(r.tile).toBe(2);                                                    // rs-v141: 6 — it grew with every day of a block
});

// ── F13 ───────────────────────────────────────────────────────────────────────────────────────────────────
test('F13: the dashboard Holiday Counter card files a New Year\'s under the year that is ending, as the Counter does', async ({ page }) => {
  const r = await page.evaluate(async ({ defs }) => {
    const P = window.P1, T = P.T;
    P.build({ defs });
    // the live rows of 201: New Year's Eve 2026, New Year's Day Jan 1–3, 2027 still filed under 2027, Christmas Day 2027
    P.hold('Christmas Day', 2027, 1, 'IR-South'); P.hold("New Year's Day", 2027, 1, 'IR-South');
    _isRestoring = true;
    S.holidays.push({ id: 100405, year: 2026, name: "New Year's Eve", date: '2026-12-31', physId: 1, group: 'IR-South', notes: 'Auto-lottery (weighted)' });
    _isRestoring = false; _markDateIdxDirty();
    nav('dashboard', document.querySelector('.snav-item[data-pg="dashboard"]')); await P.wait(150);
    const card = [...document.querySelectorAll('#dash-hols .row')].map(x => T(x.textContent)).find(t => /S1,/.test(t));
    return { card, counter: _holBlockCount(1, 'all', null) };
  }, { defs: [def(55, 'Christmas Day', ['2027-12-24', '2027-12-25', '2027-12-26']), def(56, "New Year's Day", ['2027-01-01', '2027-01-02', '2027-01-03'])] });
  expect(r.counter).toBe(2);                                                 // the New Year's of 2026 (Dec 31 + Jan 1–3) and Christmas 2027
  expect(r.card).toContain('2 holidays');                                    // rs-v141: "3 holidays"
});
