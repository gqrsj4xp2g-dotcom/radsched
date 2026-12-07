// Scheduling fixes of rs-v153. Every test here fails on rs-v152, except the one on Rebalance of weekday calls.
//
// 1. Two physicians of one group on weekday call the same day: the second day shift goes to another open site of
//    their group when the first one's site has no slot left. When such a call goes to a colleague, the day shift
//    made for it still goes with it (as on rs-v152).
// 2. Rebalance → Procedure Shifts (both kinds): a weekday caller with a day shift they can work keeps one.
// 3. The IR Shift Builder's Auto-Assign builds a full year.
// 4. Nobody is suggested for a day before they start.
// 5. An IR call given by hand to somebody on vacation is asked about.
// 6. New Year's: an open one is listed in its holiday's year, "NY 2028" is the New Year's of 2027.
// 7. A CSV history sheet's lone ISO date is that day.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');

// West of UTC, as the practice is: a CSV date read as midnight UTC is the evening before there.
test.use({ timezoneId: 'America/Indiana/Indianapolis' });

// Runs in the page once per test: window.V. Two groups; Gray and Hale (North) also have call FTE in South.
function installLib() {
  const V = window.V = {};
  V.wait = ms => new Promise(r => setTimeout(r, ms));
  V.build = () => {
    _isRestoring = true;
    S.irGroups = ['North', 'South'];
    S.sites = [['CHN', 'North'], ['CHE', 'North'], ['CHS', 'South'], ['STFS', 'South']].map(([name, irGroup]) => ({ name, irGroup, irAnchors: [], irFillins: [] }));
    S.physicians = [[12, 'Novak', 'North', 'CHN'], [13, 'Nash', 'North', 'CHN'], [14, 'Noble', 'North', 'CHE'], [21, 'Gray', 'North', 'CHN'], [22, 'Hale', 'North', 'CHN'],
      [31, 'Sato', 'South', 'CHS'], [32, 'Silva', 'South', 'CHS'], [33, 'Stone', 'South', 'STFS']].map(([id, last, irGroup, prim]) => ({
      id, first: 'T', last, role: 'IR', drFte: 0, irFte: 1, irGroup, irSitePrim: prim, anchorSite: null, drSubs: [], irSubs: [], address: '',
      shiftElig: { s1: true, wknd: false }, irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [],
    }));
    [21, 22].forEach(id => { V.p(id).irCallFte = [{ group: 'South', fte: 0.5, from: '', to: '' }, { group: 'North', fte: 0.5, from: '', to: '' }]; });
    S.irShiftSlots = {}; S.irShiftSlotLabels = {}; S.irSlots = {};
    S.sites.forEach(s => { for (let d = 1; d <= 5; d++) S.irShiftSlots[`${s.name}|${d}|1st`] = 1; });
    S.holidayDefs = []; S.holidays = []; S.irCalls = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.natLangRules = []; S.tumorBoards = []; S.clinics = []; S.openShifts = [];
    S.lockedMonths = []; S.nextId = 90000;
    S.cfg = Object.assign({}, S.cfg, { irDailyMaxYr: 80, irWkndMaxYr: 20, irDailyMax: 80, irWkndMax: 20, irDailyOwnPool: true, useSolver: 'greedy' });
    _isRestoring = false;
    V.settle();
  };
  V.settle = () => { _markDateIdxDirty(); _undoStack.length = 0; _redoStack.length = 0; _undoLastSnapAt = 0; };
  V.p = id => S.physicians.find(p => p.id === id);
  V.call = (physId, date, irGroup, callType) => { const c = { id: S.nextId++, physId, date, callType: callType || 'daily', irGroup, site: '', notes: 'Auto' }; S.irCalls.push(c); return c; };
  V.shift = (physId, date, site, notes) => { S.irShifts.push({ id: S.nextId++, physId, date, shift: '1st', site, sub: '', notes: notes === undefined ? 'Auto (with call)' : notes, irGroup: S.sites.find(s => s.name === site).irGroup }); };
  V.day = d => S.irShifts.filter(s => s.date === d).map(s => `${V.p(s.physId).last}@${s.site}`).sort();
  V.rebalance = async (typ, grp) => {
    V.nav('ir-rebalance'); renderIRRebalancePrep(); V.set('irr-yr', 2027); V.set('irr-period', 'H1'); V.set('irr-grp', grp); V.set('irr-type', typ);
    _irrPlan = null; previewIRRebalance._deferred = true; try { previewIRRebalance(); } finally { previewIRRebalance._deferred = false; }
    const swaps = (_irrPlan.daily || []).filter(a => a.isSwap).length; await applyIRRebalance(); _markDateIdxDirty(); return swaps;
  };
  V.off = (physId, start, end) => S.vacations.push({ id: S.nextId++, physId, start, end, type: 'vacation' });
  V.asked = []; V.yes = true;
  window.confirm = m => { V.asked.push(String(m)); return V.yes; };
  window.alert = m => { V.asked.push(String(m)); };
  V.set = (id, v) => { const e = document.getElementById(id); if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === String(v))) e.add(new Option(v, v)); e.value = String(v); };
  V.nav = pg => nav(pg, document.querySelector(`.snav-item[data-pg="${pg}"]`));
  // Edit a call's physician, and Add IR Call (IR Builder)
  V.edit = (id, physId, date) => { V.nav('ir-builder'); V.set('irl-mo', date.slice(0, 7)); startEditIRCall(id); V.set(`irle-phys-${id}`, physId); saveEditIRCall(id); _markDateIdxDirty(); };
  V.add = (physId, date, callType, group) => { V.nav('ir-builder'); V.set('ird-phys', physId); V.set('ird-date', date); V.set('ird-ctype', callType); V.set('ird-grp', group); addIRCallManual(); _markDateIdxDirty(); };
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 7, 12));
  await openApp(page, '/index.html?e2e=v153-sched');
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(`(${installLib})()`);
});

test('two of one group on call the same day: the second day shift goes to the open site of their group', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    // By hand: Nash has North's call, Gray (North) covers South's. CHN, the primary site of both, has one slot.
    V.build(); V.add(13, '2027-02-02', 'daily', 'North'); V.add(21, '2027-02-02', 'daily', 'South'); out.hand = V.day('2027-02-02');
    // Two slots at CHN: both stay at their primary site. No other site open: they share it, as before.
    V.build(); for (let d = 1; d <= 5; d++) S.irShiftSlots[`CHN|${d}|1st`] = 2; V.add(13, '2027-02-02', 'daily', 'North'); V.add(21, '2027-02-02', 'daily', 'South'); out.two = V.day('2027-02-02');
    V.build(); V.shift(14, '2027-02-02', 'CHE', 'Auto'); V.add(13, '2027-02-02', 'daily', 'North'); V.add(21, '2027-02-02', 'daily', 'South'); out.full = V.day('2027-02-02');
    // IR call Auto-Assign, the first half of 2027: never two at a one-slot site while another site of the group is open.
    V.build(); V.nav('ir-auto'); V.set('ira-yr', 2027); V.set('ira-period', 'H1'); _iraTogglePeriodInputs(); V.set('ira-type', 'daily'); V.set('ira-grp', 'both');
    previewIRAA._deferred = true; try { previewIRAA(); } finally { previewIRAA._deferred = false; }
    applyIRAA(); _markDateIdxDirty();
    const days = [...new Set(S.irShifts.map(s => s.date))], at = (d, n) => S.irShifts.filter(s => s.date === d && s.site === n).length;
    out.twoCallers = days.filter(d => at(d, 'CHN') + at(d, 'CHE') > 1).length;
    out.crowded = days.filter(d => (at(d, 'CHN') > 1 && !at(d, 'CHE')) || (at(d, 'CHE') > 1 && !at(d, 'CHN')));
    out.wrongGroup = S.irShifts.filter(s => s.irGroup !== V.p(s.physId).irGroup).length;
    return out;
  });
  expect(r.hand).toEqual(['Gray@CHE', 'Nash@CHN']);              // was both at CHN
  expect(r.two).toEqual(['Gray@CHN', 'Nash@CHN']);
  expect(r.full).toEqual(['Gray@CHN', 'Nash@CHN', 'Noble@CHE']);
  expect(r.twoCallers).toBeGreaterThan(10);
  expect(r.crowded).toEqual([]);
  expect(r.wrongGroup).toBe(0);
});

test('a call of such a day goes to a colleague: the day shift made for it goes with it, and back', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, d = '2027-02-02';
    // Built on rs-v152: both callers at CHN. The new holder takes over the shift there.
    const old = () => { V.build(); const a = V.call(13, d, 'North'), b = V.call(21, d, 'South'); V.shift(13, d, 'CHN'); V.shift(21, d, 'CHN'); V.settle(); return [a.id, b.id]; };
    let [a, b] = old(); V.edit(b, 22, d); out.cover = V.day(d); V.edit(b, 21, d); out.back = V.day(d);
    [a, b] = old(); V.edit(a, 12, d); out.own = V.day(d);
    // Built now, with a third site: Gray is at her anchor site RIV, and Hale takes that over, not the first open site.
    V.build(); S.sites.push({ name: 'RIV', irGroup: 'North', irAnchors: [], irFillins: [] }); for (let w = 1; w <= 5; w++) S.irShiftSlots[`RIV|${w}|1st`] = 1; V.p(21).anchorSite = 'RIV'; V.settle();
    V.add(13, d, 'daily', 'North'); V.add(21, d, 'daily', 'South'); out.built = V.day(d);
    V.edit(S.irCalls[1].id, 22, d); out.taken = V.day(d);
    return out;
  });
  expect(r).toEqual({ cover: ['Hale@CHN', 'Nash@CHN'], back: ['Gray@CHN', 'Nash@CHN'], own: ['Gray@CHN', 'Novak@CHN'],
    built: ['Gray@RIV', 'Nash@CHN'], taken: ['Hale@RIV', 'Nash@CHN'] });
});

test('Rebalance of weekday calls on such days leaves nobody working for a call they gave up', async ({ page }) => {
  // second: the site of the caller who covers South. CHN as rs-v152 built it, CHE as it is built now.
  const run = second => page.evaluate(async second => {
    V.build(); S.physicians = S.physicians.filter(p => p.id !== 14);
    // Nash holds North's call every Tuesday and Thursday from February, Gray and Hale cover South's the same days.
    let k = 0;
    for (let d = '2027-02-02'; d < '2027-06-25'; d = addDays(d, 1)) {
      const w = parseDateLocal(d).getDay(); if ((w !== 2 && w !== 4) || isHolidayBlackout(d)) continue;
      const cov = k++ % 2 ? 21 : 22; V.call(13, d, 'North'); V.call(cov, d, 'South'); V.shift(13, d, 'CHN'); V.shift(cov, d, second);
    }
    V.settle(); const swaps = await V.rebalance('daily', 'North');
    const on = new Set(S.irCalls.map(c => c.physId + '|' + c.date));
    return [swaps > 0, S.irShifts.filter(s => !on.has(s.physId + '|' + s.date)).length];
  }, second);
  expect(await run('CHN')).toEqual([true, 0]);
  expect(await run('CHE')).toEqual([true, 0]);
});

test('Rebalance → Procedure Shifts: a weekday caller keeps a day shift when a colleague on call has none', async ({ page }) => {
  const r = await page.evaluate(async () => {
    V.build();
    // Novak has North's call and no shift; Gray covers South's call and works at CHN, the only site open to him.
    V.p(21).allowedSites = ['CHN'];
    V.shift(14, '2027-02-02', 'CHE', 'Auto');                    // Feb 2: also a shift of somebody not on call. Feb 9: none.
    ['2027-02-02', '2027-02-09'].forEach(d => { V.call(12, d, 'North'); V.call(21, d, 'South'); V.shift(21, d, 'CHN'); });
    V.settle();
    await V.rebalance('shifts', 'North');
    return [V.day('2027-02-02'), V.day('2027-02-09')];
  });
  expect(r).toEqual([['Gray@CHN', 'Novak@CHE'], ['Gray@CHN']]);  // was Novak@CHN on both days: Gray on call with no shift
});

test('Rebalance → Procedure Shifts (fill to 100% FTE): a Monday\'s weekday caller keeps their shift while a colleague is on weekend call', async ({ page }) => {
  const r = await page.evaluate(async () => {
    V.build();                                                   // Nash at CHN every weekday: at quota long before June
    for (let d = '2027-01-04'; d < '2027-07-01'; d = addDays(d, 1)) { const w = parseDateLocal(d).getDay(); if (w && w < 6 && !isHolidayBlackout(d)) V.shift(13, d, 'CHN', 'Auto'); }
    V.call(12, '2027-06-11', 'North', 'weekend'); V.call(13, '2027-06-14', 'North');
    V.settle(); await V.rebalance('day-fill', 'North');
    return ['2027-06-14', '2027-06-21'].map(d => V.day(d).find(x => /CHN/.test(x)));
  });
  expect(r[0]).toBe('Nash@CHN');                                 // was given to a colleague
  expect(r[1]).not.toBe('Nash@CHN');                             // a Monday with no call: still moved, for the quota
});

test('IR Shift Builder: Auto-Assign fills a full year in one run, with both solvers', async ({ page }) => {
  await page.evaluate(() => { V.build(); V.nav('ir-shift-auto'); V.set('irsa-yr', 2027); V.set('irsa-grp', 'both'); });
  await expect(page.locator('#irsa-period option[value="year"]')).toHaveText('Full year (Jan – Dec)');
  for (const solver of ['greedy', 'mcf']) {
    await page.evaluate(s => { V.build(); S.cfg.useSolver = s; _irsaPreview = []; document.getElementById('irsa-box').innerHTML = ''; }, solver);
    await page.locator('#irsa-period').selectOption('year');
    await page.locator('#page-ir-shift-auto button', { hasText: 'Preview' }).click();
    await page.waitForFunction(() => _irsaPreview.length && !document.getElementById('irsa-progress'));
    await page.locator('#irsa-apply').click();
    const months = await page.evaluate(() => { const m = {}; S.irShifts.forEach(s => { m[s.date.slice(0, 7)] = (m[s.date.slice(0, 7)] || 0) + 1; }); return m; });
    expect(Object.keys(months).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`));
    Object.values(months).forEach(n => expect(n).toBeGreaterThanOrEqual(4 * 18));      // four one-slot sites, every weekday
  }
});

test('nobody is suggested for a day before they start: swap partners, find coverage, who is due, why this physician', async ({ page }) => {
  const r = await page.evaluate(() => {
    V.build(); V.p(14).startDate = '2027-06-01'; V.settle();
    const has = list => list.includes(14), out = {};
    ['2027-03-02', '2027-07-06'].forEach(d => {
      V.shift(13, d, 'CHN', 'Auto'); _markDateIdxDirty(); const id = S.irShifts[S.irShifts.length - 1].id;
      out[d] = [has(suggestSwapPartners('ir', id, 20).map(x => x.phys.id)),
        /Noble/.test(JSON.stringify(_aiExecuteTool('find_coverage', { date: d, shift: '1st', kind: 'ir', limit: 20 }))), has(explainShiftAssignment('ir', id).alternatives.map(x => x.physId))];
    });
    out.due = has(_predictiveSuggestions().holidayDue.map(x => x.physId));
    V.p(14).startDate = '2026-12-07'; out.dueStarted = has(_predictiveSuggestions().holidayDue.map(x => x.physId));
    return out;
  });
  expect(r['2027-07-06']).toEqual([true, true, true]);           // once started: suggested as anybody
  expect(r['2027-03-02']).toEqual([false, false, false]);        // was suggested three months before the first day
  expect([r.due, r.dueStarted]).toEqual([false, true]);
});

test('an IR call given by hand to somebody on vacation is asked about: edit, Add IR Call, week grid, weekend', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    const go = (name, yes, fn) => { V.asked = []; V.yes = yes; fn(); _markDateIdxDirty(); out[name] = [S.irCalls.map(c => `${V.p(c.physId).last} ${c.date}`), V.asked.filter(m => /on vacation/.test(m))]; };
    const fresh = () => { V.build(); V.off(13, '2027-02-01', '2027-02-08'); V.settle(); };
    const edit = (id, physId, date) => { V.nav('ir-builder'); V.set('irl-mo', '2027-02'); startEditIRCall(id); V.set(`irle-phys-${id}`, physId); if (date) V.set(`irle-date-${id}`, date); saveEditIRCall(id); };
    let c;
    fresh(); c = V.call(12, '2027-02-02', 'North'); go('editNo', false, () => edit(c.id, 13)); cancelEditIRCall();
    go('editYes', true, () => edit(c.id, 13));
    go('editSame', true, () => edit(c.id, 13));                                                             // nothing changed: no question
    fresh(); c = V.call(12, '2027-02-11', 'North'); go('editFree', false, () => edit(c.id, 13));            // not away that day: no question
    fresh(); go('addNo', false, () => V.add(13, '2027-02-02', 'daily', 'North'));
    fresh(); go('gridNo', false, () => addIRCallFromGrid({ value: '13' }, '2027-02-02', 'daily', 'North'));
    fresh(); go('wkMonday', false, () => V.add(13, '2027-01-29', 'weekend', 'North'));                      // Fri Jan 29 → Mon Feb 1, the first day off
    return out;
  });
  expect(r.editNo[0]).toEqual(['Novak 2027-02-02']);             // was saved without a question
  expect(r.editNo[1]).toHaveLength(1);
  expect(r.editNo[1][0]).toMatch(/Nash.* is on vacation on 2027-02-02\. Save anyway\?/);
  expect([r.editYes[0], r.editYes[1].length]).toEqual([['Nash 2027-02-02'], 1]);
  expect([r.editSame[0], r.editSame[1]]).toEqual([['Nash 2027-02-02'], []]);
  expect([r.editFree[0], r.editFree[1]]).toEqual([['Nash 2027-02-11'], []]);
  expect([r.addNo[0], r.addNo[1].length]).toEqual([[], 1]);
  expect([r.gridNo[0], r.gridNo[1].length]).toEqual([[], 1]);
  expect(r.wkMonday[0]).toEqual([]);
  expect(r.wkMonday[1][0]).toMatch(/on vacation on 2027-02-01, during this weekend call \(2027-01-29 to 2027-02-01\)\. Add anyway\?/);
});

test('All Call workbook: an open New Year\'s weekend is listed in the year of its holiday, as a held one is', async ({ page }) => {
  const r = await page.evaluate(() => {
    const sheet = yr => { let got = null; const x = _xlsxDownload, p = window.prompt; _xlsxDownload = (n, s) => { got = s; }; window.prompt = () => yr;
      try { exportAllCallWorkbook(yr); } finally { _xlsxDownload = x; window.prompt = p; }
      return got.find(s => s.name === 'Open slots').rows.map(row => row.map(c => c && typeof c === 'object' ? c.v : c)).filter(row => /IR holiday/.test(row.join('|')) && row.includes('North')).map(row => String(row[0])); };
    V.build();
    const def = (id, name, year, dates) => S.holidayDefs.push({ id, name, year, dates, drSlots: 0, irSlotsByGroup: { North: 1 } });
    def(1, "New Year's", 2026, ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);      // Thu Dec 31 + the weekend of Fri Jan 1
    def(2, "New Year's", 2027, ['2027-12-31', '2028-01-01', '2028-01-02']);                     // the weekend of Fri Dec 31
    def(3, 'Labor Day', 2027, ['2027-09-04', '2027-09-05', '2027-09-06']);
    def(4, 'Memorial Day', 2026, ['2027-05-29', '2027-05-30', '2027-05-31']);                   // filed under a Year its dates are not in
    V.settle();
    return { 2026: sheet('2026'), 2027: sheet('2027'), 2028: sheet('2028') };
  });
  expect(r[2026]).toEqual(['2026-12-31', '2027-01-01']);         // the weekend was under 2027
  expect(r[2027]).toEqual(['2027-05-28', '2027-09-03', '2027-12-31']);
  expect(r[2028]).toEqual([]);
});

test('Define Holidays: a New Year\'s named with its January year ("NY 2028") is filed under the year that is ending', async ({ page }) => {
  const r = await page.evaluate(async () => {
    V.build(); V.nav('holidays'); await V.wait(30); holTab('define', document.querySelectorAll('#hol-tabs .tab')[0]); await V.wait(20);
    const make = (name, dates) => {
      cancelHolDef(); const n = document.getElementById('holdef-name'); n.value = name; n.dispatchEvent(new Event('input'));
      dates.forEach(d => { document.getElementById('holdef-add-date').value = d; holdefAddDate(); });
      submitHolDef(); const d = S.holidayDefs[S.holidayDefs.length - 1]; return d && `${d.name}: ${d.year}`;
    };
    return [make('NY 2028', ['2028-01-01', '2028-01-02']), make("New Year's 2029", ['2028-12-30', '2028-12-31', '2029-01-01']), make('Christmas 2028', ['2028-12-23', '2028-12-24', '2028-12-25'])];
  });
  expect(r).toEqual(['NY 2028: 2027', "New Year's 2029: 2028", 'Christmas 2028: 2028']);   // was 2028 and 2029
  // One saved before is filed under 2028: entering it a second time is asked about, though the Year differs now.
  const again = await page.evaluate(() => {
    S.holidayDefs = [{ id: 5, name: 'NY 2028', year: 2028, dates: ['2028-01-01', '2028-01-02'], drSlots: 0, irSlotsByGroup: { North: 1 } }]; V.settle();
    cancelHolDef(); const n = document.getElementById('holdef-name'); n.value = 'NY 2028'; n.dispatchEvent(new Event('input'));
    ['2028-01-01', '2028-01-02'].forEach(d => { document.getElementById('holdef-add-date').value = d; holdefAddDate(); });
    V.asked = []; V.yes = false; submitHolDef(); return [V.asked, S.holidayDefs.map(d => `${d.name}: ${d.year}`)];
  });
  expect(again[0]).toHaveLength(1);
  expect(again[0][0]).toMatch(/^"NY 2028" is already defined, filed under 2028 \(2028-01-01, 2028-01-02\)\./);
  expect(again[1]).toEqual(['NY 2028: 2028']);
});

test('holiday history from a CSV: a cell with one ISO date is that day, not the day before', async ({ page }) => {
  const r = await page.evaluate(async () => {
    V.build(); V.nav('holidays'); await V.wait(30); holTab('define', document.querySelectorAll('#hol-tabs .tab')[0]); await V.wait(20);
    _holHistParsed = null;
    const csv = ['Physician,Holiday,Year,Shift,Subspecialty,Group,Dates', 'Novak,Christmas Day,2024,,,IR-North,2024-12-25', "Nash,New Year's Day,2025,,,IR-North,2025-01-01",
      'Noble,Labor Day,2024,,,IR-North,2024-09-01;2024-09-02', 'Sato,Labor Day,2025,,,IR-South,9/1/2025'].join('\n');
    await previewHolHistImport({ files: [new File([csv], 'hist.csv', { type: 'text/csv' })], value: '' });
    for (let i = 0; i < 100 && !_holHistParsed; i++) await V.wait(50);
    return (_holHistParsed || []).map(e => `${e.rawName} ${e.year} ${(e.dates || []).join(',')}`);
  });
  expect(r).toEqual(['Novak 2024 2024-12-25', 'Nash 2024 2025-01-01', 'Noble 2024 2024-09-01,2024-09-02', 'Sato 2025 2025-09-01']);   // was 2024-12-24 and 2024-12-31
});
