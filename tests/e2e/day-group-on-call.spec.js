// The workday follows the day group (rs-v151).
//
// A physician's regular workday (the IR procedure shift) belongs to their own IR group (p.irGroup). Call they
// hold for another group (call-FTE rows, "Also takes IR call for", holiday call) never puts them at that
// group's sites on a weekday the call covers: the day of a weekday call, the Friday and the Monday of a
// Fri→Mon call. A site their own call-day rule requires still wins. Manual paths ask, they do not refuse.
// A shift made only for a call goes with it when calls are cleared in bulk, or when the new holder works at the same
// site; otherwise it stays, so that no site loses its physician. Nothing is cleaned up without a click.
//
// Synthetic practice, shaped like the live one: seven sites in three groups, two North physicians with call
// FTE in South until May (one with no primary site), one North physician whose primary site is in South.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');

// Runs in the page once per test: window.DG.
function installLib() {
  const DG = window.DG = {};
  const SITES = [['CHN', 'North'], ['CHE', 'North'], ['Riverview', 'North'], ['CHS', 'South'], ['STFS', 'South'], ['Fran-Western', 'Western'], ['At Home / Remote', '']];
  DG.wait = ms => new Promise(r => setTimeout(r, ms));
  DG.ext = [{ group: 'South', fte: 1, from: '2027-01-01', to: '2027-05-31' }, { group: 'North', fte: 1, from: '2027-06-01', to: '' }];
  // o.cross === false: nobody has call outside their own group (the identity check).
  DG.build = o => {
    o = o || {};
    _isRestoring = true;
    S.irGroups = ['North', 'South', 'Western'];
    S.sites = SITES.map(([name, irGroup]) => ({ name, irGroup, irAnchors: [], irFillins: [] }));
    const all = SITES.map(s => s[0]).slice(0, 6);
    const roster = [
      [11, 'Nadler', 0.75, 'North', 'Riverview', []], [12, 'Novak', 1, 'North', 'CHN', []], [13, 'Nash', 1, 'North', 'CHN', []], [14, 'Noble', 1, 'North', 'CHE', []],
      [21, 'Gray', 1, 'North', 'CHN', all], [22, 'Hale', 1, 'North', '', all], [23, 'Ives', 0.5, 'North', 'CHS', ['CHE', 'CHN']],
      [31, 'Sato', 1, 'South', 'CHS', []], [32, 'Silva', 1, 'South', 'CHS', []], [33, 'Stone', 1, 'South', 'STFS', []], [34, 'Shah', 0.5, 'South', 'STFS', []],
    ];
    S.physicians = roster.map(([id, last, irFte, irGroup, prim, allowed]) => ({
      id, first: 'T', last, role: 'IR', drFte: 0, irFte, irGroup, irSitePrim: prim || null, anchorSite: null, drSubs: [], irSubs: [], address: '',
      shiftElig: { s1: true, wknd: false }, irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: allowed.slice(),
    }));
    if (o.cross !== false) [21, 22, 23].forEach(id => { DG.p(id).irCallFte = DG.ext.map(r => Object.assign({}, r)); });
    S.irShiftSlots = {}; S.irShiftSlotLabels = {}; S.irSlots = {};
    [['CHN', 2], ['CHE', 1], ['Riverview', 1], ['CHS', 2], ['STFS', 1]].forEach(([s, n]) => { for (let d = 1; d <= 5; d++) S.irShiftSlots[`${s}|${d}|1st`] = n; });
    S.holidayDefs = [{ id: 'h1', name: 'Thanksgiving', year: 2027, dates: ['2027-11-25', '2027-11-26', '2027-11-27', '2027-11-28'], drSlots: 0, irSlotsByGroup: { North: 1, South: 1 } }];
    S.irCalls = []; S.holidays = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.natLangRules = []; S.tumorBoards = []; S.clinics = []; S.openShifts = [];
    S.lockedMonths = []; S.nextId = 90000;
    S.cfg = Object.assign({}, S.cfg, { irDailyMaxYr: 60, irWkndMaxYr: 12, irDailyMax: 60, irWkndMax: 12, irDailyOwnPool: true, useSolver: 'greedy' });
    _isRestoring = false;
    DG.settle();
  };
  DG.p = id => S.physicians.find(p => p.id === id);
  DG.settle = () => { _markDateIdxDirty(); _undoStack.length = 0; _redoStack.length = 0; _undoLastSnapAt = 0; };
  DG.group = site => (S.sites.find(s => s.name === site) || {}).irGroup;
  DG.call = (physId, date, irGroup, callType, notes) => { const c = { id: S.nextId++, physId, date, callType: callType || 'daily', irGroup, site: '', notes: notes || 'Auto' }; S.irCalls.push(c); return c; };
  DG.shift = (physId, date, site, irGroup, notes) => { const s = { id: S.nextId++, physId, date, shift: '1st', site, sub: '', notes: notes === undefined ? 'Auto (with call)' : notes, irGroup }; S.irShifts.push(s); return s; };
  DG.on = (physId, date) => S.irShifts.filter(s => s.physId === physId && s.date === date).map(s => `${s.site}/${s.irGroup}`).join(',');
  DG.day = d => S.irShifts.filter(s => s.date === d).map(s => `${DG.p(s.physId).last}@${s.site}`).sort();
  // Everyone but ids is on vacation in 2027.
  DG.away = ids => { S.vacations = S.physicians.filter(p => !ids.includes(p.id)).map((p, i) => ({ id: 70000 + i, physId: p.id, start: '2027-01-01', end: '2027-12-30', type: 'vacation' })); };
  // Day shifts at a site of the group their physician is on call for that day, their own group being another one
  // (worked out here, not with the helper under test).
  DG.wrong = () => S.irShifts.filter(s => { const p = DG.p(s.physId), dow = parseDateLocal(s.date).getDay();
    return s.shift !== 'Home' && dow >= 1 && dow <= 5 && S.irCalls.some(c => c.physId === p.id && c.irGroup !== p.irGroup && c.irGroup === DG.group(s.site) && s.date >= c.date && s.date <= (c.callType === 'weekend' ? addDays(c.date, 3) : c.date)); })
    .map(s => `${DG.p(s.physId).last} ${s.date} ${s.site}`);
  DG.draw = async () => { DG.nav('holidays'); document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'all'; previewHolRandom(); const box = document.getElementById('haa-box').textContent; await applyHolRandom(); await DG.wait(50); _markDateIdxDirty(); return box; };
  DG.text = () => JSON.stringify([S.irShifts, S.irCalls]);
  // Confirm / alert text collected; the answer to confirm is `yes`.
  DG.asked = []; DG.yes = true;
  window.confirm = m => { DG.asked.push(String(m)); return DG.yes; };
  window.alert = m => { DG.asked.push(String(m)); };
  DG.year = (id) => { const e = document.getElementById(id); if (![...e.options].some(o => o.value === '2027')) { const o = document.createElement('option'); o.value = '2027'; o.textContent = '2027'; e.appendChild(o); } e.value = '2027'; };
  DG.nav = pg => nav(pg, document.querySelector(`.snav-item[data-pg="${pg}"]`));
  DG.calls = (period, typ, ym) => {
    DG.nav('ir-auto'); DG.year('ira-yr');
    document.getElementById('ira-period').value = period; _iraTogglePeriodInputs();
    if (ym) document.getElementById('ira-mo').value = ym;
    document.getElementById('ira-type').value = typ || 'both'; document.getElementById('ira-grp').value = 'both';
    S.iraPreview = []; previewIRAA._deferred = true;
    try { previewIRAA(); } finally { previewIRAA._deferred = false; }
    return (S.iraPreview || []).map(a => [a.physId, a.date, a.callType, a.irGroup, a.notes].join('|'));
  };
  DG.shifts = async (period, solver, ym) => {
    S.cfg.useSolver = solver || 'greedy';
    DG.nav('ir-shift-auto'); DG.year('irsa-yr');
    document.getElementById('irsa-period').value = period; _irsaTogglePeriodInputs();
    if (ym) document.getElementById('irsa-mo').value = ym;
    document.getElementById('irsa-grp').value = 'both';
    _irsaPreview = []; document.getElementById('irsa-box').innerHTML = '';
    previewIRShiftAA(); await DG.wait(100);
    for (let i = 0; i < 1200 && (document.getElementById('irsa-progress') || !document.getElementById('irsa-box').textContent.trim()); i++) await DG.wait(50);
    await DG.wait(100);
    return _irsaPreview.map(a => [a.physId, a.date, a.site, a.irGroup, a.notes].join('|'));
  };
  DG.rebal = async (typ, period) => {
    DG.nav('ir-rebalance'); renderIRRebalancePrep(); DG.year('irr-yr');
    document.getElementById('irr-period').value = period || 'H1'; document.getElementById('irr-grp').value = 'both'; document.getElementById('irr-type').value = typ;
    _irrPlan = null; previewIRRebalance._deferred = true;
    try { previewIRRebalance(); } finally { previewIRRebalance._deferred = false; }
    for (let i = 0; i < 600 && !_irrPlan; i++) await DG.wait(50);
    const P = _irrPlan || {};
    return [].concat(P.daily || [], P.weekend || [], P.shifts || []).map(a => [a.physId, a.date, a.callType || a.site, a.irGroup, a.isSwap ? 1 : 0].join('|'));
  };
  DG.hash = rows => { const s = rows.join('\n'); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return rows.length + ':' + ('0000000' + h.toString(16)).slice(-8); };
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 7, 12));
  await openApp(page, '/index.html?e2e=day-group');
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(`(${installLib})()`);
});

test('the one answer: Friday and Monday of a weekend call count, other days, own and third-group sites do not', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build();
    const g = DG.p(21), no = (site, d) => _irDayGroupBlock(g, site, d) !== '';
    DG.call(21, '2027-02-03', 'South'); DG.call(21, '2027-02-12', 'South', 'weekend'); _markDateIdxDirty();
    const out = {
      day: no('CHS', '2027-02-03'), why: _irDayGroupBlock(g, 'STFS', '2027-02-03'), thu: no('CHS', '2027-02-04'), own: no('CHN', '2027-02-03'), third: no('Fran-Western', '2027-02-03'),
      fri: no('CHS', '2027-02-12'), sat: no('CHS', '2027-02-13'), mon: no('STFS', '2027-02-15'), tue: no('CHS', '2027-02-16'), remote: no('At Home / Remote', '2027-02-03'),
    };
    // a site with no group of its own belongs to the group of its first anchor
    S.sites.push({ name: 'Clinic', irGroup: null, irAnchors: [31], irFillins: [21] });
    out.mixed = no('Clinic', '2027-02-03');
    // their own group's call changes nothing; no group of their own: the rule does not apply
    DG.call(12, '2027-02-03', 'North'); _markDateIdxDirty();
    out.ownCall = _irDayGroupBlock(DG.p(12), 'CHS', '2027-02-03');
    g.irGroup = null; out.noGroup = no('CHS', '2027-02-03');
    return out;
  });
  expect(r).toEqual({ day: true, why: 'on call for South that day, so the workday stays in their own group (North)', thu: false, own: false, third: false,
    fri: true, sat: false, mon: true, tue: false, remote: false, mixed: true, ownCall: '', noGroup: false });
});

test('IR call builder: every North physician on weekday call for South works that day at a North site open to them, filed under North', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build();
    DG.calls('H1', 'both'); applyIRAA(); _markDateIdxDirty();
    const cross = S.irCalls.filter(c => c.callType === 'daily' && c.irGroup === 'South' && [21, 22, 23].includes(c.physId));
    return { n: [21, 22, 23].map(id => cross.filter(c => c.physId === id).length > 0), where: [...new Set(cross.map(c => c.physId + ' ' + DG.on(c.physId, c.date)))].sort(),
      noShift: S.irCalls.filter(c => c.callType === 'daily' && !DG.on(c.physId, c.date)).length };
  });
  expect(r.n).toEqual([true, true, true]);
  expect(r.where).toEqual(['21 CHN/North', '22 CHN/North', '23 CHN/North']);   // Ives' primary site is CHS: not used
  expect(r.noShift).toBe(0);
});

test('a call-day rule that requires a site of the call\'s group still wins; the shift is counted under their own group', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build();
    DG.p(21).callDayRules = [{ callType: 'ir-call', requiredSite: 'chs ' }]; DG.p(22).callDayRules = [{ callType: 'ir-weekend', requiredSite: 'CHS' }];
    DG.call(21, '2027-02-03', 'South'); DG.call(22, '2027-02-12', 'South', 'weekend'); DG.call(22, '2027-02-03', 'South'); _markDateIdxDirty();
    const out = { weekday: _irDayGroupBlock(DG.p(21), 'CHS', '2027-02-03'), other: !!_irDayGroupBlock(DG.p(21), 'STFS', '2027-02-03'),
      mon: _irDayGroupBlock(DG.p(22), 'CHS', '2027-02-15'), weekendRuleOnWeekday: !!_irDayGroupBlock(DG.p(22), 'CHS', '2027-02-03') };
    DG.p(21).callDayRules = [{ callType: 'any-call', requiredSite: 'CHS' }];
    _ensureIRShiftForCall(21, '2027-02-03', 'South', '', 'manual-add');
    out.shift = DG.on(21, '2027-02-03');
    return out;
  });
  expect(r).toEqual({ weekday: '', other: true, mon: '', weekendRuleOnWeekday: true, shift: 'CHS/North' });
});

test('week grid, Add IR Call with a South site, and holiday call pair the shift at a North site; with no group of their own nothing changes', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build(); const out = {};
    DG.call(23, '2027-02-03', 'South'); _ensureIRShiftForCall(23, '2027-02-03', 'South', 'CHS', 'manual-add'); out.manual = DG.on(23, '2027-02-03');
    _syncHolidayToIRCall(23, '2027-11-25', 'Thanksgiving', 'IR-South'); out.holiday = DG.on(23, '2027-11-25');
    out.holCall = S.irCalls.filter(c => c.date === '2027-11-25').map(c => c.physId + '/' + c.irGroup).join();
    // every North site ruled out: still not the South one
    DG.p(22).siteRules = ['CHN', 'CHE', 'Riverview'].map(site => ({ site, blocked: true })); DG.p(22).irSitePrim = 'CHS';
    DG.call(22, '2027-02-04', 'South'); _ensureIRShiftForCall(22, '2027-02-04', 'South', 'CHS', 'manual-add'); out.ruledOut = DG.group(DG.on(22, '2027-02-04').split('/')[0]);
    const x = DG.p(21); x.irGroup = null; x.irSitePrim = 'CHS'; DG.call(21, '2027-02-08', 'South'); _ensureIRShiftForCall(21, '2027-02-08', 'South', '', 'manual-add'); out.noGroupPrim = DG.on(21, '2027-02-08');
    x.irSitePrim = null; DG.call(21, '2027-02-10', 'South'); _ensureIRShiftForCall(21, '2027-02-10', 'South', '', 'manual-add'); out.noGroupNoPrim = DG.on(21, '2027-02-10');
    return out;
  });
  expect(r).toEqual({ manual: 'CHN/North', holiday: 'CHN/North', holCall: '23/South', ruledOut: 'North', noGroupPrim: 'CHS/', noGroupNoPrim: 'At Home / Remote/' });
});

// Only CHS has slots, only Gray (North, a registered fill-in there) is in that week; on call for South on Tuesday and over the weekend.
const onlyGray = `() => {
  DG.build(); S.irShiftSlots = {}; for (let d = 1; d <= 5; d++) S.irShiftSlots['CHS|' + d + '|1st'] = 1;
  Object.assign(S.sites.find(s => s.name === 'CHS'), { irAnchors: [31], irFillins: [21] });
  S.vacations = S.physicians.filter(p => p.id !== 21).map((p, i) => ({ id: 70000 + i, physId: p.id, start: '2027-01-01', end: '2027-06-30', type: 'vacation' }));
  DG.call(21, '2027-02-09', 'South'); DG.call(21, '2027-02-12', 'South', 'weekend'); DG.settle();
}`;
const EXPECT_GRAY = { tue: false, wed: true, thu: true, fri: false, mon: false, nextTue: true };
const grayDays = `rows => { const at = d => rows.some(x => x.startsWith('21|' + d + '|CHS')); return { tue: at('2027-02-09'), wed: at('2027-02-10'), thu: at('2027-02-11'), fri: at('2027-02-12'), mon: at('2027-02-15'), nextTue: at('2027-02-16') }; }`;

for (const solver of ['greedy', 'mcf']) {
  test(`${solver} shift builder: a cross-group fill-in is not used at the group they are on call for; the slot stays open with the reason`, async ({ page }) => {
    const r = await page.evaluate(`(async () => { (${onlyGray})(); const rows = await DG.shifts('month', '${solver}', '2027-02');
      return { days: (${grayDays})(rows), groups: [...new Set(rows.map(x => x.split('|')[3]))], text: document.getElementById('irsa-box').textContent.replace(/\\s+/g, ' ') }; })()`);
    expect(r.days).toEqual(EXPECT_GRAY);
    expect(r.groups).toEqual(['North']);
    expect(r.text).toContain('on call for South that day, so the workday stays in their own group (North)');
    expect(r.text).toContain('A physician on call for another IR group works that day in their own group');
  });
}

test('Day-Fill and "Cross-fill IR Shortages" leave the same slots open', async ({ page }) => {
  const r = await page.evaluate(`(async () => { (${onlyGray})(); const fill = (${grayDays})(await DG.rebal('day-fill', 'H1'));
    S.sites.find(s => s.name === 'CHS').irAnchors = []; S.sites.find(s => s.name === 'CHS').irFillins = [];
    fillDRHomeForIR({ mode: 'cross-group', ym: '2027-02', silent: true });
    return { fill, cross: (${grayDays})(S.irShifts.map(s => [s.physId, s.date, s.site].join('|'))) }; })()`);
  expect(r.fill).toEqual(EXPECT_GRAY);
  expect(r.cross).toEqual({ ...EXPECT_GRAY, nextTue: false });   // the day after a weekend call is kept free there anyway
});

test('Rebalance procedure shifts and Day-Fill: a North physician at CHS on their South call day goes to a North site, a South physician takes CHS', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const typ of ['shifts', 'day-fill']) {
      DG.build();
      S.irShiftSlots = {}; for (let d = 1; d <= 5; d++) S.irShiftSlots['CHS|' + d + '|1st'] = 1;
      DG.call(22, '2027-02-03', 'South'); DG.shift(22, '2027-02-03', 'CHS', 'South'); DG.shift(31, '2027-02-04', 'CHS', 'South', 'Auto'); DG.settle();
      await DG.rebal(typ, 'H1'); const before = DG.text(); await applyIRRebalance(); _markDateIdxDirty();
      out[typ] = { hale: DG.on(22, '2027-02-03'), chs: S.irShifts.filter(s => s.date === '2027-02-03' && s.site === 'CHS').map(s => DG.group('CHS') === DG.p(s.physId).irGroup) };
      undoLastEdit(); out[typ].undone = DG.text() === before;
    }
    return out;
  });
  expect(r).toEqual({ shifts: { hale: 'CHN/North', chs: [true], undone: true }, 'day-fill': { hale: 'CHN/North', chs: [true], undone: true } });
});

test('Rebalance IR calls: the shift made only for a call goes when the new holder is at the same site, else it stays; shifts from the builder or by hand stay; one Undo', async ({ page }) => {
  const r = await page.evaluate(async () => {
    DG.build();
    _irYearSlots('daily', 2027, 'South').filter(d => d < '2027-04-01').forEach((d, i) => { DG.call(31, d, 'South'); DG.shift(31, d, 'CHS', 'South', ['Auto (with call)', 'Auto (with call)', 'Auto', 'by hand'][i % 4]); });
    DG.settle(); const before = DG.text(), n0 = S.irShifts.filter(s => s.notes !== 'Auto (with call)').map(s => s.id), days = [...new Set(S.irShifts.map(s => s.date))];
    await DG.rebal('daily', 'H1'); await applyIRRebalance(); _markDateIdxDirty();
    const daily = S.irCalls.filter(c => c.callType === 'daily'), held = new Set(daily.map(c => c.physId + '|' + c.date));
    const out = { moved: daily.filter(c => c.physId !== 31 && c.date < '2027-04-01').length > 20, noShift: daily.filter(c => !DG.on(c.physId, c.date)).length,
      leftOver: S.irShifts.filter(s => _irIsPairedShift(s) && !held.has(s.physId + '|' + s.date)).length, kept: n0.every(id => S.irShifts.some(s => s.id === id)), empty: days.filter(d => !S.irShifts.some(s => s.date === d && s.site === 'CHS')),
      cross: [...new Set(daily.filter(c => c.irGroup === 'South' && [21, 22, 23].includes(c.physId)).map(c => DG.on(c.physId, c.date)))],
      said: /\d+ proc shift\(s\) went with the call they were made for/.test(document.getElementById('irr-preview').textContent) };
    undoLastEdit(); out.undone = DG.text() === before;
    return out;
  });
  expect(r).toEqual({ moved: true, noShift: 0, leftOver: 0, kept: true, empty: [], cross: ['CHN/North'], said: true, undone: true });
});

test('IR call planners: no South call on a day a North physician already works at a South site, weekend Friday and Monday included; a shift left from an earlier call moves instead', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build(); const why = (d, k) => _irCallDayGroupBlock(DG.p(21), d, k, 'South');
    DG.shift(21, '2027-02-03', 'CHS', 'North', 'Auto (cross-group fill-in)'); DG.shift(21, '2027-02-15', 'STFS', 'North', ''); DG.shift(21, '2027-02-19', 'CHS', 'North', ''); DG.shift(21, '2027-02-08', 'CHS', 'South'); DG.settle();
    const out = { day: why('2027-02-03', 'daily'), mon: !!why('2027-02-12', 'weekend'), fri: !!why('2027-02-19', 'weekend'), next: why('2027-02-26', 'weekend'), left: why('2027-02-08', 'daily'),
      hard: _irCallHardBlock(DG.p(21), '2027-02-03', 'daily', 'South'), north: _irCallDayGroupBlock(DG.p(21), '2027-02-03', 'daily', 'North') };
    // only Gray is in: the builder leaves 3 Feb open with the reason, and gives the 8th with the old shift moved
    S.vacations = S.physicians.filter(p => p.id !== 21).map((p, i) => ({ id: 70000 + i, physId: p.id, start: '2027-01-01', end: '2027-12-30', type: 'vacation' }));
    const rows = DG.calls('month', 'daily', '2027-02'); out.built = ['2027-02-03', '2027-02-08'].map(d => rows.some(x => x.startsWith(`21|${d}|daily|South`)));
    out.text = document.getElementById('ira-box').textContent.includes('Gray=works at CHS on 2027-02-03');
    applyIRAA(); _markDateIdxDirty(); out.eighth = DG.on(21, '2027-02-08');
    out.third = DG.on(21, '2027-02-03');
    return out;
  });
  expect(r).toEqual({ day: 'works at CHS on 2027-02-03 (South call, but their day group is North)', mon: true, fri: true, next: '', left: '',
    hard: 'works at CHS on 2027-02-03 (South call, but their day group is North)', north: '', built: [false, true], text: true, eighth: 'CHN/North', third: 'CHS/North' });
});

test('manual adds and edits ask with the reason and are not refused; the AI assistant is told; suggestions leave them out', async ({ page }) => {
  const r = await page.evaluate(async () => {
    DG.build(); DG.call(21, '2027-02-03', 'South'); DG.call(21, '2027-02-09', 'South'); DG.settle();
    const REASON = 'Gray is on call for South that day, so the workday stays in their own group (North)', out = {};
    const ctx = { physId: 21, date: '2027-02-03', site: 'CHS', shift: '1st', kind: 'ir-shift', ym: '2027-02' };
    out.violation = _gatherManualRuleViolations(DG.p(21), ctx).includes(REASON);
    out.home = _gatherManualRuleViolations(DG.p(21), Object.assign({}, ctx, { shift: 'Home' })).includes(REASON);
    // ✏ edit: No keeps it, Yes saves it
    const s = DG.shift(21, '2027-02-03', 'CHN', 'North', ''); DG.nav('ir-shifts'); document.getElementById('irsf-mo').value = '2027-02'; startEditIRShift(s.id);
    document.getElementById('ire-site-' + s.id).value = 'CHS'; DG.asked = []; DG.yes = false; saveEditIRShift(s.id); out.no = s.site; out.asked = DG.asked.some(m => m.includes(REASON));
    DG.yes = true; saveEditIRShift(s.id); out.yes = s.site;
    out.card = document.getElementById('irs-daygroup').textContent.trim();          // placed there by hand: not nagged about
    // a call's shift put at CHS by hand is the owner's choice from then on; "assign over quota" asks and counts it under North
    const t = DG.shift(22, '2027-02-11', 'CHN', 'North'); DG.call(22, '2027-02-11', 'South'); _markDateIdxDirty(); startEditIRShift(t.id); document.getElementById('ire-site-' + t.id).value = 'CHS'; saveEditIRShift(t.id); out.byHand = [t.site, t.notes];
    DG.call(22, '2027-02-18', 'South'); _markDateIdxDirty(); const over = { physId: 22, date: '2027-02-18', site: 'CHS', irGroup: 'South' };
    DG.asked = []; DG.yes = false; _assignOverQuotaNow(over); out.overNo = [DG.on(22, '2027-02-18'), DG.asked.length]; DG.yes = true; _assignOverQuotaNow(over); out.overYes = DG.on(22, '2027-02-18'); _markDateIdxDirty();
    // the AI assistant: refused at CHS; with no site named it picks their own group's
    DG.p(21).irSitePrim = 'CHS'; const ai = (site, force) => _aiExecuteTool('assign_ir_shift', { physId: 21, date: '2027-02-09', shift: '1st', site, force });
    out.ai = /on call for South that day/.test((await ai('CHS')).error || ''); const a2 = await ai(undefined, true); out.aiOwn = a2.ok ? DG.on(21, '2027-02-09') : a2.error;
    S.irShifts = S.irShifts.filter(x => x.date !== '2027-02-09');
    // sick cover / swap suggestions
    const chs = DG.shift(31, '2027-02-09', 'CHS', 'South', 'Auto');
    _markDateIdxDirty(); out.swap = suggestSwapPartners('ir', chs.id, 20).some(c => c.phys.id === 21); out.sick = _sickDayGroupWhy(DG.p(21), { kind: 'ir', id: chs.id }).length > 0; out.sickOther = _sickDayGroupWhy(DG.p(22), { kind: 'ir', id: chs.id });
    return out;
  });
  expect(r).toEqual({ violation: true, home: false, no: 'CHN', asked: true, yes: 'CHS', card: '', byHand: ['CHS', 'Reassigned by hand'], overNo: ['', 1], overYes: 'CHS/North', ai: true, aiOwn: 'CHN/North', swap: false, sick: true, sickOther: '' });
});

test('clearing IR calls in bulk removes the shifts made only for them, says how many, and is one Undo step', async ({ page }) => {
  await page.evaluate(() => {
    DG.build();
    DG.call(31, '2027-02-02', 'South'); DG.shift(31, '2027-02-02', 'CHS', 'South');                                  // goes
    DG.call(21, '2027-02-03', 'South'); DG.shift(21, '2027-02-03', 'CHN', 'North', 'Auto-paired with IR call (manual-add)');   // goes
    DG.call(32, '2027-02-04', 'South'); DG.shift(32, '2027-02-04', 'CHS', 'South', 'Auto');                          // from the shift builder: stays
    DG.call(33, '2027-02-08', 'South'); DG.shift(33, '2027-02-08', 'STFS', 'South', 'by hand');                      // by hand: stays
    DG.shift(34, '2027-02-09', 'STFS', 'South');                                                                     // left from an older call: not this clear's
    DG.call(34, '2027-02-10', 'South'); DG.shift(34, '2027-02-10', 'STFS', 'South', 'Auto (with call) [swap-approved]');   // swapped to them: stays
    DG.call(31, '2027-03-02', 'South'); DG.shift(31, '2027-03-02', 'CHS', 'South');                                  // another month
    S.holidays.push({ id: 1, physId: 31, date: '2027-11-25', name: 'Thanksgiving', year: 2027, group: 'IR-South' }); _syncHolidayToIRCall(31, '2027-11-25', 'Thanksgiving', 'IR-South');
    DG.settle(); window.before = DG.text(); DG.nav('ir-builder'); document.getElementById('irl-mo').value = '2027-02'; DG.done = clearIRCalls('month');
  });
  const dlg = page.locator('[role=dialog]', { hasText: 'Delete 5 IR calls?' });
  await expect(dlg).toContainText('2 day shifts made only for these calls go too.');
  await dlg.getByRole('button', { name: 'Delete' }).click();
  const r = await page.evaluate(async () => {
    await DG.done; const out = { feb: S.irShifts.filter(s => s.date.startsWith('2027-02')).map(s => s.date.slice(8) + ' ' + s.notes), mar: DG.on(31, '2027-03-02'),
      toast: document.body.textContent.includes('Cleared 5 IR call(s) and 2 day shift(s) made only for them') };
    out.audit = (S.auditLog || []).filter(e => e.action === 'irCall.clear').map(e => (e.detail || {}).pairedShiftsRemoved).pop();
    undoLastEdit(); out.undone = DG.text() === window.before;
    return out;
  });
  expect(r).toMatchObject({ feb: ['04 Auto', '08 by hand', '09 Auto (with call)', '10 Auto (with call) [swap-approved]'], mar: 'CHS/South', toast: true, undone: true });
  // everything, with February locked: nothing goes
  await page.evaluate(() => { S.lockedMonths = ['2027-02']; window.before = DG.text(); DG.done = clearIRCalls('all'); });
  await page.locator('[role=dialog]', { hasText: 'IR calls?' }).getByRole('button', { name: 'Delete' }).click();
  expect(await page.evaluate(async () => { await DG.done; return DG.text() === window.before; })).toBe(true);
  // unlocked: the holiday call and its shift stay
  await page.evaluate(() => { S.lockedMonths = []; DG.done = clearIRCalls('all'); });
  await page.locator('[role=dialog]', { hasText: 'IR calls?' }).getByRole('button', { name: 'Delete' }).click();
  expect(await page.evaluate(async () => { await DG.done; return [S.irCalls.map(c => c.date), DG.on(31, '2027-11-25'), DG.on(31, '2027-03-02')]; })).toEqual([['2027-11-25'], 'CHS/South', '']);
});

test('deleting or editing one call: no site is left empty, a shift added with the call by hand goes with it, a day already worked stays', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build(); const out = {}, D = '2027-02-02', made = 'Auto-paired with IR call (manual-add)', all = () => S.irShifts.map(s => `${DG.p(s.physId).last}@${s.site}: ${s.notes}`);
    const edit = (c, who) => { DG.nav('ir-builder'); document.getElementById('irl-mo').value = c.date.slice(0, 7); startEditIRCall(c.id); document.getElementById('irle-phys-' + c.id).value = String(who); saveEditIRCall(c.id); _markDateIdxDirty(); };
    const one = (who, d, note) => { DG.build(); const c = DG.call(31, d, 'South'); DG.shift(31, d, 'CHS', 'South', note); DG.settle(); const before = DG.text(); if (who) edit(c, who); else removeIRCall(c.id); const x = all(); if (who) undoLastEdit(); else DG.back[1](); out.undone = out.undone !== false && DG.text() === before; return x; };
    _toastUndoDelete = (...a) => { DG.back = a; };   // the Undo on the message after a delete
    // ✏ to Ives (North): she works the day in North, Sato's workday at CHS stays; to Silva (CHS): it moves with the call; to Silva on vacation: nothing
    out.north = one(23, D); out.same = one(32, D);
    DG.build(); const v = DG.call(31, D, 'South'); DG.shift(31, D, 'CHS', 'South'); S.vacations.push({ id: 70000, physId: 32, start: D, end: D, type: 'vacation' }); DG.settle(); edit(v, 32); out.away = all();
    out.past = one(32, '2026-12-01');
    // × on a call: the IR call builder's shift fills a slot and stays, one added with the call by hand goes
    out.del = one(0, D); out.delHand = one(0, D, made); out.told = DG.back[0]; out.delPast = one(0, '2026-12-01', made);
    DG.build(); const a = DG.call(31, D, 'South'); DG.shift(31, D, 'CHS', 'South'); _aiExecuteTool('remove_shift', { type: 'irCall', shiftId: a.id }); out.ai = [S.irCalls.length, ...all()];
    const s = DG.shift(31, '2027-02-04', 'CHS', 'South'); DG.nav('ir-shifts'); reassignIRShift(s.id, 32); out.given = s.notes;
    return out;
  });
  expect(r).toEqual({ north: ['Sato@CHS: Auto', 'Ives@CHN: Auto-paired with IR call (reassigned)'], same: ['Silva@CHS: Auto-paired with IR call (reassigned)'], away: ['Sato@CHS: Auto'], past: ['Sato@CHS: Auto (with call)'],
    del: ['Sato@CHS: Auto (with call)'], delHand: [], told: 'IR call removed — Sato, T · 2027-02-02, with the day shift added for it', delPast: ['Sato@CHS: Auto-paired with IR call (manual-add)'], undone: true, ai: [0, 'Sato@CHS: Auto (with call)'], given: 'Reassigned by hand' });
});

test('changing a physician\'s IR group moves nothing by itself: it says how many workdays and offers the move, one Undo step', async ({ page }) => {
  const setup = () => {
    DG.build(); const p = DG.p(34); p.irCallPools = []; p.irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }];
    ['2026-11-30', '2027-02-02', '2027-02-04', '2027-03-02'].forEach(d => { DG.call(34, d, 'South'); DG.shift(34, d, 'STFS', 'South'); });
    DG.call(34, '2027-02-08', 'South'); DG.shift(34, '2027-02-08', 'STFS', 'South', 'by hand');
    ['2026-12-01', '2027-02-10', '2027-02-11'].forEach(d => DG.shift(34, d, 'STFS', 'South', 'Auto')); DG.shift(34, '2027-02-12', 'CHN', 'South', 'Auto');
    S.lockedMonths = ['2027-03']; DG.settle(); DG.nav('physicians'); editPhys(34); document.getElementById('p-irgrp').value = 'North'; document.getElementById('p-irsiteprim').value = '';
    window.shifts0 = JSON.stringify(S.irShifts); _saveEditPhys(34);
  };
  await page.evaluate(setup);
  const dlg = page.locator('[role=dialog]', { hasText: 'Move 2 workdays to the new group?' });
  await expect(dlg).toContainText('1 more stays');
  await expect(dlg).toContainText('3 other future day shifts of Shah, T at another group\'s sites stay as they are: change them on the IR Shift Builder page.');
  expect(await page.evaluate(() => JSON.stringify(S.irShifts) === window.shifts0)).toBe(true);
  await dlg.getByRole('button', { name: 'Leave them' }).click();
  expect(await page.evaluate(() => [JSON.stringify(S.irShifts) === window.shifts0, DG.p(34).irGroup])).toEqual([true, 'North']);
  await page.evaluate(setup); await dlg.getByRole('button', { name: 'Move', exact: true }).click();
  await expect.poll(() => page.evaluate(() => S.irShifts.slice(0, 5).map(s => `${s.date} ${s.site}/${s.irGroup}`))).toEqual(
    ['2026-11-30 STFS/South', '2027-02-02 CHN/North', '2027-02-04 CHN/North', '2027-03-02 STFS/South', '2027-02-08 STFS/South']);
  expect(await page.evaluate(() => { undoLastEdit(); return [JSON.stringify(S.irShifts) === window.shifts0, DG.p(34).irGroup]; })).toEqual([true, 'North']);
});

test('the physician import offers the same move', async ({ page }) => {
  await page.evaluate(() => {
    DG.build(); DG.call(34, '2027-02-02', 'South'); DG.shift(34, '2027-02-02', 'STFS', 'South'); DG.settle(); window.shifts0 = JSON.stringify(S.irShifts);
    _xlPhysData = { willCreate: [], willUpdate: [{ _existingId: 34, last: 'Shah', first: 'T', irGroup: 'North' }] }; DG.done = applyPhysImport();
  });
  const dlg = page.locator('[role=dialog]', { hasText: 'Move 1 workday to the new group?' });
  await expect(dlg).toContainText('Shah');
  expect(await page.evaluate(() => JSON.stringify(S.irShifts) === window.shifts0)).toBe(true);
  await dlg.getByRole('button', { name: 'Move', exact: true }).click();
  await expect.poll(() => page.evaluate(() => DG.on(34, '2027-02-02'))).toBe('CHN/North');
});

test('sick cover for a call: the day shift of the physician who is out stays to be covered; a colleague who may take it gets no other one', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, cover = (i, who, a) => { const e = document.createElement('select'); e.id = 'sick-cover-' + i; e.innerHTML = `<option value="${who}">x</option>`; document.body.appendChild(e); _applySickCover(31, i, a); e.remove(); _markDateIdxDirty(); };
    // Silva is free (she can take CHS), Ives is North (works at CHN), Silva already works at STFS
    for (const [k, who, busy] of [['free', 32], ['north', 23], ['busy', 32, true]]) {
      DG.build(); const c = DG.call(31, '2027-02-03', 'South'), s = DG.shift(31, '2027-02-03', 'CHS', 'South'); if (busy) DG.shift(32, '2027-02-03', 'STFS', 'South', 'Auto'); DG.settle(); const before = DG.text();
      cover(1, who, { kind: 'irCall', id: c.id, date: c.date, label: 'IR Call' }); out[k] = [c.physId, ...DG.day(c.date)];
      if (k === 'north') { undoLastEdit(); out.undone = DG.text() === before; }
      if (busy || k === 'free') { cover(0, busy ? 33 : 32, { kind: 'ir', id: s.id, date: c.date, shift: '1st', site: 'CHS', label: 'IR 1st CHS' }); out[k + 'Then'] = DG.day(c.date); }
    }
    return out;
  });
  expect(r).toEqual({ free: [32, 'Sato@CHS'], freeThen: ['Silva@CHS'], north: [23, 'Ives@CHN', 'Sato@CHS'], undone: true, busy: [32, 'Sato@CHS', 'Silva@STFS'], busyThen: ['Silva@STFS', 'Stone@CHS'] });
});

// What is already there: workdays at CHS on South call days, one counted under the wrong group, shifts left from removed calls.
const messy = `() => {
  DG.build(); S.lockedMonths = ['2027-04'];
  ['2026-12-01', '2027-02-02', '2027-02-04', '2027-04-06'].forEach(d => { DG.call(21, d, 'South'); DG.shift(21, d, 'CHS', 'South'); });
  DG.call(22, '2027-02-12', 'South', 'weekend'); DG.shift(22, '2027-02-15', 'STFS', 'North', 'Auto (cross-group fill-in)').slotLabel = 'Room 2';
  DG.call(22, '2027-02-24', 'South'); DG.shift(22, '2027-02-24', 'CHS', 'North', 'asked for by the owner');
  DG.shift(23, '2027-03-09', 'CHN', 'South');
  ['2026-12-02', '2027-02-09', '2027-02-10', '2027-03-10', '2027-04-07'].forEach(d => DG.shift(31, d, 'CHS', 'South'));
  DG.shift(31, '2027-03-11', 'CHS', 'South', 'Auto'); DG.settle();
}`;

test('IR Shift Builder card: the preview is what is applied, each with a backup, an audit line and one Undo step; past and locked days stay', async ({ page }) => {
  await page.evaluate(`(${messy})(); window.before = DG.text(); window.snaps = []; _snapshotBeforeBulk = async k => { snaps.push(k); return true; }; DG.nav('ir-shifts')`);
  const card = page.locator('#irs-daygroup');
  await expect(card).toContainText('3 workdays are at another group\'s site on days the physician is on call there.');
  await expect(card).toContainText('1 day shift made for a call is at the physician\'s own group\'s site but counted under another group.');
  await expect(card).toContainText('1 more was placed by hand and stays. 1 more is in a locked month and stays.');
  await expect(card).toContainText('4 day shifts were created for a call that has since been removed. Removing them leaves those slots open for the shift builder to fill.');
  await expect(card).toContainText('They are 4 of the 9 South day shifts in 2027 (44%) from today on, so you may prefer to keep them.');
  await card.locator('#irs-dg-move-show').click(); await card.locator('#irs-dg-remove-show').click();
  expect(await card.locator('#irs-dg-a-tbl tbody tr').allInnerTexts().then(x => x.map(t => t.replace(/\s+/g, ' ').trim()))).toEqual([
    'Tue 2027-02-02 Gray, T North South CHS CHN', 'Thu 2027-02-04 Gray, T North South CHS CHN', 'Mon 2027-02-15 Hale, T North South STFS CHN',
    'Tue 2027-03-09 Ives, T North — CHN (counted under South) CHN (counted under North)']);
  expect(await card.locator('#irs-dg-b-tbl tbody tr').allInnerTexts().then(x => x.map(t => t.replace(/\s+/g, ' ').trim()))).toEqual(['Ives, T 1 2027-03: 1', 'Sato, T 3 2027-02: 2 · 2027-03: 1']);
  expect(await page.evaluate(() => DG.text() === window.before)).toBe(true);
  await expect(card).toContainText('1 of them is in the list above too: removing deletes it as well.');
  await expect(card.locator('#irs-dg-move')).toHaveText('Correct 4');
  await card.locator('#irs-dg-move').click();
  await expect(card.locator('#irs-dg-a')).toHaveCount(0);
  await expect(page.locator('body')).toContainText('3 workdays moved to the physician\'s own group, 1 day shift now counted under the physician\'s own group.');
  const moved = await page.evaluate(() => {
    const out = { g: ['2026-12-01', '2027-02-02', '2027-02-04', '2027-04-06'].map(d => DG.on(21, d)), h: [DG.on(22, '2027-02-15'), DG.on(22, '2027-02-24')], label: S.irShifts.find(s => s.date === '2027-02-15').slotLabel, i: DG.on(23, '2027-03-09'), snaps: window.snaps.slice() };
    undoLastEdit(); out.undone = DG.text() === window.before; return out;
  });
  expect(moved).toEqual({ g: ['CHS/South', 'CHN/North', 'CHN/North', 'CHS/South'], h: ['CHN/North', 'CHS/North'], label: '', i: 'CHN/North', snaps: ['ir-day-group-move'], undone: true });
  await card.locator('#irs-dg-remove-show').click(); await card.locator('#irs-dg-remove').click();
  await expect(card.locator('#irs-dg-b')).toHaveCount(0);
  const gone = await page.evaluate(() => { const out = { sato: S.irShifts.filter(s => s.physId === 31).map(s => s.date), ives: DG.on(23, '2027-03-09'), n: S.irCalls.length, snaps: window.snaps.slice() }; undoLastEdit(); out.undone = DG.text() === window.before; return out; });
  expect(gone).toEqual({ sato: ['2026-12-02', '2027-04-07', '2027-03-11'], ives: '', n: 6, snaps: ['ir-day-group-move', 'ir-day-group-remove'], undone: true });
});

test('a list that changed while the backup was written is not applied', async ({ page }) => {
  await page.evaluate(`(${messy})(); DG.nav('ir-shifts'); _dgToggle('move'); _snapshotBeforeBulk = async () => { S.irCalls = S.irCalls.filter(c => c.date !== '2027-02-02'); window.before = JSON.stringify(S.irShifts); return true; }`);
  await page.locator('#irs-dg-move').click();
  await expect(page.locator('body')).toContainText('Nothing was changed: the schedule changed since this list was made.');
  expect(await page.evaluate(() => JSON.stringify(S.irShifts) === window.before)).toBe(true);
});

test('loading the app, an update from another device and opening the page change nothing; with nothing to fix there is no card', async ({ page }) => {
  const r = await page.evaluate(`(async () => {
    (${messy})(); const before = DG.text();
    const data = JSON.parse(JSON.stringify({ physicians: S.physicians, sites: S.sites, irGroups: S.irGroups, irShifts: S.irShifts, irCalls: S.irCalls, holidays: [], holidayDefs: S.holidayDefs, cfg: S.cfg, lockedMonths: S.lockedMonths, nextId: S.nextId, savedAt: new Date(Date.now() + 60000).toISOString(), _schemaVersion: S._schemaVersion }));
    _hasUnsavedChanges = false; const seq = _dirtySeq;
    const applied = _applyRemoteData(data); const same = DG.text() === before; const dirty = _dirtySeq - seq;
    DG.nav('ir-shifts'); const card = document.getElementById('irs-daygroup').textContent.length > 0; const after = DG.text() === before, dirty2 = _dirtySeq - seq;
    S.irShifts = []; DG.nav('ir-shifts');
    return { applied: applied !== false, same, dirty, card, after, dirty2, none: document.getElementById('irs-daygroup').innerHTML };
  })()`);
  expect(r).toEqual({ applied: true, same: true, dirty: 0, card: true, after: true, dirty2: 0, none: '' });
});

for (const typ of ['shifts', 'day-fill']) {
  test(`Rebalance (${typ}) gives no day shift to a physician on vacation, and running it again adds none`, async ({ page }) => {
    const r = await page.evaluate(async typ => {
      const run = async () => { const n = []; for (let i = 0; i < 3; i++) { await DG.rebal(typ, 'H1'); await applyIRRebalance(); _markDateIdxDirty(); n.push(S.irShifts.length); } return n; }, out = {};
      // their own-group shift goes to a colleague because they are away: nothing in its place (as in rs-v150)
      DG.build(); DG.call(21, '2027-02-03', 'South'); DG.shift(21, '2027-02-03', 'CHN', 'North');
      S.vacations.push({ id: 70001, physId: 21, start: '2027-02-01', end: '2027-02-05', type: 'vacation' }); DG.settle(); await run(); out.away = DG.on(21, '2027-02-03');
      DG.build(); DG.call(21, '2027-02-03', 'South'); DG.shift(21, '2027-02-03', 'CHS', 'South');
      S.vacations.push({ id: 70001, physId: 21, start: '2027-02-01', end: '2027-02-05', type: 'vacation' }); DG.settle(); await run(); out.awayAtCHS = DG.on(21, '2027-02-03');
      // off CHS because of the call: one shift in their own group, once
      DG.build(); S.irShiftSlots = {}; for (let d = 1; d <= 5; d++) S.irShiftSlots['CHS|' + d + '|1st'] = 1;
      DG.call(22, '2027-02-03', 'South'); DG.shift(22, '2027-02-03', 'CHS', 'South'); DG.shift(31, '2027-02-04', 'CHS', 'South', 'Auto'); DG.settle(); const n = await run(); out.same = n[0] === n[1] && n[1] === n[2]; out.hale = DG.on(22, '2027-02-03');
      return out;
    }, typ);
    expect(r).toEqual({ away: '', awayAtCHS: '', same: true, hale: 'CHN/North' });
  });
}

// The live case: Gray and Hale were South when calls and shifts were built, then moved to North.
test('Rebalance shifts and Day-Fill leave every weekday caller on a shift while colleagues on South call come back to North; a second run adds none', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async () => {
    const out = {};
    for (const typ of ['day-fill', 'shifts']) {
      DG.build({ cross: false }); [21, 22].forEach(id => { DG.p(id).irGroup = 'South'; }); DG.p(21).irSitePrim = 'CHS'; DG.p(23).irSitePrim = 'CHN';
      S.physicians.forEach((p, i) => { [4, 9, 17].forEach(w => { const mon = addDays('2027-01-04', ((w + i * 3) % 25) * 7); S.vacations.push({ id: 70000 + S.vacations.length, physId: p.id, start: mon, end: addDays(mon, 4), type: 'vacation' }); }); }); DG.settle();
      DG.calls('H1', 'both'); applyIRAA(); await DG.shifts('H1', 'greedy'); applyIRShiftAA();
      [21, 22].forEach(id => { DG.p(id).irGroup = 'North'; DG.p(id).irCallFte = DG.ext.map(x => Object.assign({}, x)); }); DG.p(21).irSitePrim = 'CHN'; DG.settle();
      const had = S.irCalls.filter(c => c.callType === 'daily' && DG.on(c.physId, c.date)), wrong = DG.wrong().length, n = [];
      out[typ] = { wrong: wrong > 10, lost: [] };
      for (let i = 0; i < 3; i++) { await DG.rebal(typ, 'H1'); await applyIRRebalance(); _markDateIdxDirty(); n.push(S.irShifts.length); out[typ].lost.push(...had.filter(c => !DG.on(c.physId, c.date)).map(c => `${DG.p(c.physId).last} ${c.date}`)); }
      out[typ].again = n[2] - n[0];
    }
    return out;
  });
  expect(r).toEqual({ 'day-fill': { wrong: true, lost: [], again: 0 }, shifts: { wrong: true, lost: [], again: 0 } });
});

test('holiday call given by a click: a call-made shift at CHS moves to their own group; the draw leaves out a physician who works at CHS that Friday or Monday, with the reason', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {}, setup = () => { DG.build(); DG.p(21).irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }]; S.holidayDefs[0].irSlotsByGroup = { South: 1 }; DG.away([21]); };
    setup(); DG.shift(21, '2027-11-25', 'CHS', 'South'); DG.shift(21, '2027-11-29', 'CHS', 'South'); DG.settle(); const before = DG.text();
    await DG.draw(); out.drawn = S.irCalls.map(c => `${c.physId} ${c.date} ${c.irGroup}`); out.days = [DG.on(21, '2027-11-25'), DG.on(21, '2027-11-29')]; undoLastEdit(); out.undone = DG.text() === before;
    // the mirror a load runs moves nothing
    S.holidays.push({ id: 1, physId: 21, date: '2027-11-25', name: 'Thanksgiving', year: 2027, group: 'IR-South' }); DG.settle(); _resyncAllHolidaysCore(); out.load = DG.on(21, '2027-11-25');
    for (const d of ['2027-11-26', '2027-11-29']) { setup(); DG.shift(21, d, 'CHS', 'North', 'Auto (cross-group fill-in)'); DG.settle(); const box = await DG.draw(); out[d] = [S.irCalls.length, box.includes(`Thanksgiving [IR South] (Gray, T works at CHS on ${d} (South call, but their day group is North))`)]; }
    return out;
  });
  expect(r).toEqual({ drawn: ['21 2027-11-25 South', '21 2027-11-26 South'], days: ['CHN/North', 'CHN/North'], undone: true, load: 'CHS/South', '2027-11-26': [0, true], '2027-11-29': [0, true] });
});

test('assigning, reassigning and editing holiday call by hand ask when the physician works at that group\'s site; No changes nothing', async ({ page }) => {
  const r = await page.evaluate(() => {
    const WHY = 'Gray works at CHS on 2027-11-29 (South call, but their day group is North)', out = {};
    DG.build(); DG.p(21).irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }]; DG.shift(21, '2027-11-29', 'CHS', 'North', 'Auto (cross-group fill-in)'); DG.settle(); DG.nav('holidays');
    window.confirm = m => { DG.asked.push(String(m)); return DG.yes || !String(m).includes('Assign the holiday call anyway?'); };
    const set = (id, v) => { const e = document.getElementById(id); if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === String(v))) e.add(new Option(v, v)); e.value = v; };
    const add = () => { set('hol-phys', 21); set('hol-date', '2027-11-25'); set('hol-grp', 'IR-South'); set('hol-name', 'Thanksgiving'); set('hol-yr', '2027'); addHoliday(); };
    const asked = f => { DG.asked = []; f(); return DG.asked.filter(m => m.includes(WHY)).length; };
    DG.yes = false; out.addNo = [asked(add), S.holidays.length]; DG.yes = true; out.addYes = [asked(add), S.holidays.length];
    // ↔ of Sato's block to Gray
    S.holidays.forEach(h => { h.physId = 31; }); S.irCalls = []; DG.settle();
    const re = () => { reassignHoliday(S.holidays[0].id); set('hol-reassign-sel', 21); doReassignHoliday(S.holidays[0].id); };
    DG.yes = false; out.reNo = [asked(re), S.holidays.filter(h => h.physId === 21).length]; DG.yes = true; out.reYes = [asked(re), S.holidays.filter(h => h.physId === 21).length];
    // ✏ of one date; a note edit does not ask
    const sat = S.holidays.find(h => h.date === '2027-11-27'); S.holidays = [sat]; sat.physId = 31; S.irCalls = []; DG.settle(); renderHolTable();
    const ed = (id, v) => () => { startEditHoliday(sat.id); set(`hol-edit-${id}-${sat.id}`, v); saveEditHoliday(sat.id); };
    DG.yes = false; out.edNo = [asked(ed('phys', 21)), sat.physId]; DG.yes = true; out.edYes = [asked(ed('phys', 21)), sat.physId]; out.edNote = [asked(ed('notes', 'x')), sat.notes];
    return out;
  });
  expect(r).toEqual({ addNo: [1, 0], addYes: [1, 4], reNo: [1, 0], reYes: [1, 4], edNo: [1, 31], edYes: [1, 21], edNote: [0, 'x'] });
});

test('no South call, from the builder or by hand without a question, when the shift left at CHS has no North site to move to', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, why = d => _irCallDayGroupBlock(DG.p(21), d, 'daily', 'South') !== '';
    DG.build(); DG.p(21).dayConditions = [{ dow: 2, requiredSite: 'CHS', schedType: 'ir-shift' }]; DG.shift(21, '2027-02-09', 'CHS', 'South'); DG.away([21]); DG.settle();
    const rows = DG.calls('month', 'daily', '2027-02'); out.tue = rows.some(x => x.startsWith('21|2027-02-09|daily|South')); out.wed = rows.some(x => x.startsWith('21|2027-02-')); applyIRAA(); _markDateIdxDirty(); out.wrong = DG.wrong();
    out.asks = _gatherManualRuleViolations(DG.p(21), { physId: 21, date: '2027-02-09', kind: 'ir-call', shift: 'ir-call', irGroup: 'South', ym: '2027-02' }).some(x => x.includes('works at CHS'));
    // a call-day rule: the site it names is the only one; a second shift that day, a locked month and a past day do not move either
    DG.build(); ['2026-12-01', '2027-02-03', '2027-02-04', '2027-03-02'].forEach(d => DG.shift(21, d, 'CHS', 'South')); DG.shift(21, '2027-02-04', 'CHN', 'North', 'Auto'); S.lockedMonths = ['2027-03']; DG.settle();
    out.free = why('2027-02-03'); out.second = why('2027-02-04'); out.locked = why('2027-03-02'); out.past = why('2026-12-01');
    DG.p(21).callDayRules = [{ callType: 'ir-call', requiredSite: 'CHE' }]; DG.p(21).siteRules = [{ site: 'CHE', blocked: true }]; out.rule = why('2027-02-03');
    return out;
  });
  expect(r).toEqual({ tue: false, wed: true, wrong: [], asks: true, free: false, second: true, locked: true, past: true, rule: true });
});

test('a shift the owner keeps at CHS after the question, or changes by hand, is theirs: no card, no Reset takes it; their text stays', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build(); ['2027-02-03', '2027-02-09', '2027-02-11'].forEach(d => DG.call(21, d, 'South')); DG.call(31, '2027-02-02', 'South'); DG.call(31, '2027-02-16', 'South');
    const edit = DG.shift(21, '2027-02-03', 'CHN', 'North', 'Auto'), given = DG.shift(31, '2027-02-09', 'CHS', 'South', 'MCF (on-call)'), same = DG.shift(21, '2027-02-11', 'CHS', 'South'),
      own = DG.shift(31, '2027-02-02', 'CHS', 'South'), plain = DG.shift(31, '2027-02-16', 'CHS', 'South'); DG.settle();
    DG.nav('ir-shifts'); document.getElementById('irsf-mo').value = '2027-02'; renderIRShiftTable();
    const save = (s, f) => { startEditIRShift(s.id); Object.keys(f || {}).forEach(k => { document.getElementById(`ire-${k}-${s.id}`).value = f[k]; }); saveEditIRShift(s.id); _markDateIdxDirty(); };
    DG.asked = []; save(edit, { site: 'CHS' }); reassignIRShift(given.id, 21); _markDateIdxDirty(); save(same); save(plain);
    const n = DG.asked.filter(m => m.includes('on call for South that day')).length;
    save(own, { site: 'STFS', slot: 'Biopsy', notes: 'Auto (with call) (ask Stone) - clinic, keep' });
    // only a note, or a slot label: theirs for every clean-up, but the mark stays
    DG.call(31, '2027-02-17', 'South'); DG.call(31, '2027-02-18', 'South'); const noted = DG.shift(31, '2027-02-17', 'CHS', 'South'), label = DG.shift(31, '2027-02-18', 'CHS', 'South'); renderIRShiftTable();
    save(noted, { notes: 'Auto (with call) ask Stone' }); save(label, { slot: 'Biopsy' });
    const f = _irDayGroupRows(), paired = _irPairedLeft({ gone: new Set(S.irCalls.map(c => c.id)) });
    return { asked: n, notes: [edit, given, same, own, plain, noted, label].map(s => `${s.site}: ${s.notes}`), move: f.rows.length, hand: f.hand, reset: paired.map(s => s.date), text: _irIsAutoShift({ notes: 'Autopsy clinic' }) };
  });
  expect(r).toEqual({ asked: 3, notes: ['CHS: Reassigned by hand', 'CHS: Reassigned by hand (on-call)', 'CHS: Reassigned by hand', 'STFS: Reassigned by hand (ask Stone) - clinic, keep', 'CHS: Auto (with call)', 'CHS: Auto (with call) ask Stone', 'CHS: Auto (with call)'],
    move: 0, hand: 3, reset: ['2027-02-16'], text: false });
});

test('a holiday call given to a colleague takes its day shift along, also after a note or another site was set on it', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, D = '2027-11-25';
    for (const [k, f] of [['plain', {}], ['note', { notes: 'Auto-paired with IR call (holiday-sync) starts at 9' }], ['site', { site: 'STFS' }]]) {
      DG.build(); S.holidays.push({ id: 1, physId: 31, date: D, name: 'Thanksgiving', year: 2027, group: 'IR-South' }); _syncHolidayToIRCall(31, D, 'Thanksgiving', 'IR-South'); DG.settle();
      const s = S.irShifts.find(x => x.date === D && x.physId === 31); DG.nav('ir-shifts'); document.getElementById('irsf-mo').value = '2027-11'; renderIRShiftTable();
      startEditIRShift(s.id); Object.keys(f).forEach(x => { document.getElementById(`ire-${x}-${s.id}`).value = f[x]; }); saveEditIRShift(s.id); _markDateIdxDirty();
      const had = DG.day(D); _removeHolidayIRCall(31, D, 'IR-South'); out[k] = [had, DG.day(D)];
    }
    return out;
  });
  expect(r).toEqual({ plain: [['Sato@CHS'], []], note: [['Sato@CHS'], []], site: [['Sato@STFS'], []] });
});

for (const typ of ['shifts', 'day-fill']) {
  test(`Rebalance (${typ}): a shift kept at CHS by hand stays there and holds its slot; a call's shift counted under another group leaves its physician with a workday`, async ({ page }) => {
    test.setTimeout(90_000);
    const r = await page.evaluate(async typ => {
      const run = async () => { await DG.rebal(typ, 'H1'); await applyIRRebalance(); _markDateIdxDirty(); }, D = '2027-02-03', out = {};
      DG.build(); DG.call(21, D, 'South'); const s = DG.shift(21, D, 'CHS', 'South', 'Reassigned by hand'); [31, 32, 33].forEach(id => DG.shift(id, '2027-02-04', 'CHS', 'South', 'Auto')); DG.settle(); await run();
      const x = S.irShifts.find(y => y.id === s.id); out.hand = [x && `${x.physId} ${x.site}: ${x.notes}`, DG.on(21, D), S.irShifts.filter(y => y.date === D && y.site === 'CHS').length <= 2];
      // Gray came from South: the shift made for the call stands at CHN, counted under South; South has no use for it
      DG.build(); DG.call(21, D, 'South'); DG.shift(21, D, 'CHN', 'South'); DG.shift(31, '2027-02-04', 'CHS', 'South', 'Auto'); DG.settle(); await run(); out.misfiled = DG.on(21, D) !== '';
      return out;
    }, typ);
    expect(r).toEqual({ hand: ['21 CHS: Reassigned by hand', 'CHS/South', true], misfiled: true });
  });
}

test('IR call builder: day slots left open by a shift that moves home are named in the result', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build(); DG.away([21]); for (let d = '2027-02-01'; d < '2027-03-01'; d = addDays(d, 1)) if (parseDateLocal(d).getDay() % 6) DG.shift(21, d, 'CHS', 'South');
    DG.settle(); const n0 = S.irShifts.filter(s => s.site === 'CHS').length; DG.calls('month', 'daily', '2027-02'); applyIRAA(); _markDateIdxDirty();
    return { lost: n0 - S.irShifts.filter(s => s.site === 'CHS').length, said: +(/(\d+) day slot\(s\) open now: fill them/.exec(document.getElementById('ira-box').textContent) || [])[1] };
  });
  expect(r.lost).toBeGreaterThan(0);
  expect(r.said).toBe(r.lost);
});

test('after a bulk clear the message has an Undo button for that step; after another change it undoes nothing', async ({ page }) => {
  const clear = async () => {
    await page.evaluate(() => { DG.build(); ['2027-02-02', '2027-02-04'].forEach(d => { DG.call(31, d, 'South'); DG.shift(31, d, 'CHS', 'South'); }); DG.settle(); window.before = DG.text(); DG.nav('ir-builder'); document.getElementById('irl-mo').value = '2027-02'; DG.done = clearIRCalls('month'); });
    await page.locator('[role=dialog]', { hasText: 'Delete 2 IR calls?' }).getByRole('button', { name: 'Delete' }).click();
    await page.evaluate(async () => { await DG.done; });
  };
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last(), same = () => page.evaluate(() => DG.text() === window.before);
  await clear(); expect(await same()).toBe(false); await undo.click(); expect(await same()).toBe(true);
  await clear(); await page.evaluate(() => { _undoLastSnapAt = 0; DG.call(32, '2027-03-02', 'South'); triggerSave(); window.after = DG.text(); });
  await undo.click(); expect(await page.evaluate(() => DG.text() === window.after)).toBe(true);
  await expect(page.locator('body')).toContainText('Not undone: something else changed since.');
});

test('Reset All takes a backup and leaves day shifts already worked', async ({ page }) => {
  await page.evaluate(() => { DG.build(); window.snaps = []; _snapshotBeforeBulk = async k => { snaps.push(k); return true; }; ['2026-11-10', '2027-02-02'].forEach(d => { DG.call(31, d, 'South'); DG.shift(31, d, 'CHS', 'South'); }); DG.settle(); DG.nav('ir-builder'); DG.done = clearIRCalls('all'); });
  const dlg = page.locator('[role=dialog]', { hasText: 'Delete 2 IR calls?' });
  await expect(dlg).toContainText('1 day shift made only for one of these calls goes too. Shifts before today, from the shift builder, or added or changed by hand stay.');
  await dlg.getByRole('button', { name: 'Delete' }).click();
  expect(await page.evaluate(async () => { await DG.done; return [S.irCalls.length, DG.on(31, '2026-11-10'), DG.on(31, '2027-02-02'), snaps]; })).toEqual([0, 'CHS/South', '', ['clear-ir-calls']]);
});

test('Cross-coverage finder leaves out who is on call for that group; sick cover of a call moves a call-made shift', async ({ page }) => {
  const r = await page.evaluate(() => {
    DG.build(); const out = {}, finder = d => _crossGroupSuggestions({ date: d, site: 'CHS', _group: 'South', shift: '1st' }, {}).map(x => x.phys.last);
    DG.call(21, '2027-02-12', 'South', 'weekend'); DG.away([21]); DG.settle(); out.finder = [finder('2027-02-12'), finder('2027-02-10')];
    DG.build(); const c = DG.call(31, '2027-02-03', 'South'); DG.shift(21, '2027-02-03', 'CHS', 'South'); DG.settle();
    out.sick = _sickDayGroupWhy(DG.p(21), { kind: 'irCall', id: c.id });
    return out;
  });
  expect(r).toEqual({ finder: [[], ['Gray']], sick: '' });
});

// "swaps can be wherever" (the owner, 2026-12-07)
test('swaps and claims are free: no question on approval, the partner is suggested, and the card leaves their workdays alone', async ({ page }) => {
  const r = await page.evaluate(async () => {
    DG.build(); const out = {};
    // Gray (North) has South weekend call from Fri Feb 12; Hale's CHS shift on Mon Feb 15 can go to Gray.
    DG.call(21, '2027-02-12', 'South', 'weekend'); const chs = DG.shift(31, '2027-02-15', 'CHS', 'South', 'Auto'); DG.settle();
    out.rule = !!_irDayGroupBlock(DG.p(21), 'CHS', '2027-02-15');
    out.partner = suggestSwapPartners('ir', chs.id, 50).some(c => c.phys.id === 21);
    S.swapRequests = [{ id: 1, status: 'pending', fromPhysId: 31, toPhysId: 21, offeredAssignment: { kind: 'ir', id: chs.id, physId: 31, date: '2027-02-15', shift: '1st', site: 'CHS' } }];
    const init = _initAuthClient; let sent = 0; DG.asked = [];
    _initAuthClient = () => ({ rpc: async () => { sent++; return { data: { ok: false, error: 'test' } }; } });
    try{ await resolveSwap(1, 'approved'); } finally { _initAuthClient = init; }
    out.approve = [DG.asked.filter(m => /on call for|day group/.test(m)).length, sent];
    // The card: a call that came by swap, the marketplace or a claim, or a workday made with one; the last is the builder's
    DG.build();
    DG.call(21, '2027-02-03', 'South', 'daily', 'Auto [swap-approved]'); DG.shift(21, '2027-02-03', 'CHS', 'South', 'Auto');
    DG.call(22, '2027-02-04', 'South', 'daily', 'Auto [marketplace]'); DG.shift(22, '2027-02-04', 'CHS', 'South', 'Auto-paired with IR call (marketplace)');
    DG.call(21, '2027-02-09', 'South', 'daily', 'Claimed'); DG.shift(21, '2027-02-09', 'CHS', 'South', 'Auto-paired with IR call (open-shift-claim)');
    DG.call(22, '2027-02-10', 'South'); DG.shift(22, '2027-02-10', 'CHS', 'South', 'Auto [swap-approved]');
    DG.call(21, '2027-02-11', 'South'); DG.shift(21, '2027-02-11', 'CHS', 'South'); DG.settle();
    const f = _irDayGroupRows(); out.card = [f.rows.concat(f.stay).map(x => x.s.date), f.hand];
    return out;
  });
  expect(r).toEqual({ rule: true, partner: true, approve: [0, 1], card: [['2027-02-11'], 0] });
});

test('the card: a second shift that day stays where it is, and the shift of a physician whose call was swapped away is not called left over', async ({ page }) => {
  const r = await page.evaluate(async () => {
    DG.build(); DG.call(21, '2027-02-03', 'South'); DG.shift(21, '2027-02-03', 'CHN', 'North', 'Auto'); DG.shift(21, '2027-02-03', 'CHS', 'South');
    DG.call(32, '2027-02-09', 'South', 'daily', 'Auto [swap-approved]'); DG.shift(31, '2027-02-09', 'CHS', 'South'); DG.call(32, '2027-02-11', 'South', 'daily', 'Auto [marketplace]'); DG.shift(22, '2027-02-11', 'CHN', 'North');
    DG.shift(12, '2027-02-09', 'CHN', 'North'); DG.settle(); DG.nav('ir-shifts'); _dgToggle('move');
    return { row: document.getElementById('irs-dg-a-tbl').textContent.includes('stays: also works at CHN that day'), btn: !!document.getElementById('irs-dg-move'), left: _irLeftoverRows().rows.map(s => `${s.physId} ${s.date}`) };
  });
  expect(r).toEqual({ row: true, btn: false, left: ['12 2027-02-09'] });
});

test('changing the IR group when nothing can move says how many workdays stay', async ({ page }) => {
  await page.evaluate(() => {
    DG.build(); const p = DG.p(34); p.irCallFte = [{ group: 'South', fte: 1, from: '', to: '' }]; DG.call(34, '2027-03-02', 'South'); DG.shift(34, '2027-03-02', 'STFS', 'South'); S.lockedMonths = ['2027-03'];
    DG.settle(); DG.nav('physicians'); editPhys(34); document.getElementById('p-irgrp').value = 'North'; _saveEditPhys(34);
  });
  await expect(page.locator('body')).toContainText('1 future workday made for IR calls stays with the group Shah, T left (a locked month, another shift that day, or no site of the new group their rules allow).');
  expect(await page.evaluate(() => DG.on(34, '2027-03-02'))).toBe('STFS/South');
});

test('Rebalance of calls on a full schedule opens no day slot, run after run; with shifts left at CHS that move home the preview and the result say how many', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async () => {
    DG.build(); DG.calls('H1', 'both'); applyIRAA(); await DG.shifts('H1', 'greedy'); applyIRShiftAA(); DG.settle();
    // open slots by day and site; a run's count is the ones that lost their physician
    const open = () => { const o = {}; for (let d = '2027-01-01'; d < '2027-07-01'; d = addDays(d, 1)) Object.keys(S.irShiftSlots).forEach(k => { const [site, dow] = k.split('|'); if (+dow === parseDateLocal(d).getDay() && !isHolidayBlackout(d)) o[d + site] = Math.max(0, S.irShiftSlots[k] - S.irShifts.filter(s => s.date === d && s.site === site && s.shift === '1st').length); }); return o; };
    const lost = (a, b) => Object.keys(b).reduce((n, k) => n + Math.max(0, b[k] - a[k]), 0);
    const run = async () => { const n0 = open(); await DG.rebal('both', 'H1'); const pre = +(/leaves (\d+) day slot/.exec((document.getElementById('irr-opens') || {}).textContent) || [0, 0])[1];
      await applyIRRebalance(); _markDateIdxDirty(); return { pre, done: +(/(\d+) day slot\(s\) open now/.exec(document.getElementById('irr-preview').textContent) || [0, 0])[1], real: lost(n0, open()) }; };
    const full = [await run(), await run()];
    // Gray has a shift left at CHS from an older call on every weekday: the ones on Gray's new South call days move home
    DG.build(); for (let d = '2027-01-04'; d < '2027-03-01'; d = addDays(d, 1)) { const dow = parseDateLocal(d).getDay(); if (dow >= 1 && dow <= 5) DG.shift(21, d, 'CHS', 'South'); }
    _irYearSlots('daily', 2027, 'South').filter(d => d < '2027-03-01').forEach(d => DG.call(31, d, 'South')); DG.settle();
    return { full, left: await run() };
  });
  expect(r.full).toEqual([{ pre: 0, done: 0, real: 0 }, { pre: 0, done: 0, real: 0 }]);
  expect(r.left.real).toBeGreaterThan(0);
  expect(r.left).toEqual({ pre: r.left.real, done: r.left.real, real: r.left.real });
});

// With nobody on call outside their own group every build gives the plan rs-v150 gives. The values were recorded
// from rs-v150 (8baf9de); RAD_E2E_REF_URL=<url of that index.html> compares with it live as well.
// One differs on purpose since rs-v153: the fill to 100% FTE leaves Noble, on weekday call Mon Jun 21, the shift that
// day (rs-v150 gave it to a colleague: '880:26edcd74').
const V150 = {
  callsMonth: '46:cee97bc1', callsHalf: '251:3574b85f', callsYear: '504:5d17d8e0', applied: '504:5d17d8e0 410:f4da36d7',
  greedyMonth: '123:8fb18543', greedyH2: '690:6689e977', greedyH1: '685:eda0e8f4', mcfMonth: '123:dc0a23c4',
  mcfH2: '690:844ab960', mcfH1: '685:d0027cc4', withShifts: '1095:d6fbc25e', 'rebalance both': '252:a5c6e8fc',
  'rebalance daily': '204:66b56d3d', 'rebalance weekend': '46:1eb40c88', 'rebalance shifts': '889:b443c98c', 'rebalance day-fill': '880:127caf3e',
};
const identityRun = `(async () => {
  DG.build({ cross: false }); const out = {}, h = DG.hash;
  S.physicians.forEach((p, i) => { [4, 17, 30, 43].forEach(w => { const mon = addDays('2027-01-04', ((w + i * 3) % 50) * 7); S.vacations.push({ id: 70000 + S.vacations.length, physId: p.id, start: mon, end: addDays(mon, 4), type: 'vacation' }); }); });
  Object.assign(S.sites.find(s => s.name === 'CHE'), { irAnchors: [14, 12], irFillins: [31, 33, 23] }); DG.p(12).anchorSite = 'CHN'; DG.p(31).anchorSite = 'CHS';
  DG.p(13).callDayRules = [{ callType: 'any-call', requiredSite: 'CHN' }]; DG.p(34).siteRules = [{ site: 'CHS', blocked: true }]; DG.settle();
  out.callsMonth = h(DG.calls('month', 'both', '2027-03')); out.callsHalf = h(DG.calls('H1', 'both')); out.callsYear = h(DG.calls('year', 'both'));
  applyIRAA(); _markDateIdxDirty(); const rows = a => a.map(x => [x.physId, x.date, x.site || x.callType, x.irGroup, x.notes].join('|'));
  out.applied = h(rows(S.irCalls)) + ' ' + h(rows(S.irShifts));
  for (const solver of ['greedy', 'mcf']) { out[solver + 'Month'] = h(await DG.shifts('month', solver, '2027-03')); out[solver + 'H2'] = h(await DG.shifts('H2', solver)); out[solver + 'H1'] = h(await DG.shifts('H1', solver)); }
  applyIRShiftAA(); _markDateIdxDirty(); out.withShifts = h(rows(S.irShifts));
  for (const typ of ['both', 'daily', 'weekend', 'shifts', 'day-fill']) out['rebalance ' + typ] = h(await DG.rebal(typ, typ === 'weekend' ? 'H2' : 'H1'));
  return out;
})()`;
test('with nobody on call outside their own group, month, half-year and year builds and Rebalance give the rs-v150 plan', async ({ page }) => {
  test.setTimeout(240_000);
  const now = await page.evaluate(identityRun);
  if (process.env.RAD_E2E_REF_URL) {
    await openApp(page, process.env.RAD_E2E_REF_URL); await launchSyntheticUser(page, 'superuser'); await page.evaluate(`(${installLib})()`);
    expect(now).toEqual(Object.assign(await page.evaluate(identityRun), { 'rebalance day-fill': V150['rebalance day-fill'] }));
  }
  expect(now).toEqual(V150);
});
