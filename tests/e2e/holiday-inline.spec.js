// Holiday call stays in line with the rule without a separate tool (rs-v141).
//
// rs-v140 gave each call holiday its closest weekend, but only for definitions it created; an existing one was
// brought in line by a separate "Bring existing holidays in line" tool. On 2026-11-30 the owner imported the
// 2027 holidays and ran Auto-Assign: the import reported Thanksgiving 2027 "already defined" (Thursday only)
// and left it, so the weekend after Thanksgiving was drawn as regular call ("the weekend after thanksgiving
// isnt being assigned properly"). Now:
//  • Import official holidays brings the existing holidays in line itself (one confirm, one backup);
//  • every place that draws or builds call says when a holiday is out of line, with a one-click fix;
//  • Holiday Auto-Assign reaches the IR calendar for every IR group, not only North and South;
//  • Reset All / Reset Month in the IR Call Builder leave holiday call alone;
//  • deleting a holiday assignment leaves an audit entry;
//  • the holiday draw leaves a holiday that is already over alone, does not draw a day another holiday
//    definition already holds for the pool, and counts time off over the whole IR call it creates (Fri→Mon).
// Every test here fails on rs-v140.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');

// Runs in the page: the live practice's IR South side on 2026-11-30 (real ids, no names).
function buildLive(opts) {
  opts = opts || {};
  _isRestoring = true;
  const base = { first: 'T', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [] };
  const ir = (id, last, irGroup, irFte, extra) => Object.assign({}, base, { id, last, role: 'IR', drFte: 0, irFte, irGroup, shiftElig: { s1: true, wknd: false } }, extra || {});
  S.irGroups = opts.groups || ['North', 'South', 'Western'];
  S.physicians = [
    ir(200, 'P200', 'South', 1, { irSitePrim: 'CHS' }), ir(201, 'P201', 'South', 1, { irSitePrim: 'CHS' }),
    ir(203, 'P203', 'South', 1, { irSitePrim: 'STFS' }), ir(205, 'P205', 'South', 1, { irSitePrim: 'STFS' }),
    ir(206, 'P206', 'South', 0.5, { irSitePrim: 'CHS' }), ir(103840, 'P103840', 'South', 1, { startDate: '2027-05-01' }),
    ir(26388, 'P26388', 'North', 1, { irSitePrim: 'CHN' }), ir(26389, 'P26389', 'North', 1, { irSitePrim: 'CHN' }),
  ].concat(opts.extraPhys ? opts.extraPhys.map(a => ir.apply(null, a)) : []);
  const slots = { drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } };
  const def = (id, name, year, dates, notes) => Object.assign({ id, name, year, dates, notes: notes || 'Official' }, slots);
  S.holidayDefs = [
    def(100338, 'NY', 2027, ['2026-12-31'], ''),
    def(100327, "New Year's Day", 2027, ['2027-01-01', '2027-01-02', '2027-01-03']),
    def(100330, 'Memorial Day', 2027, ['2027-05-29', '2027-05-30', '2027-05-31']),
    def(100332, 'Independence Day', 2027, ['2027-07-03', '2027-07-04', '2027-07-05']),
    def(100333, 'Labor Day', 2027, ['2027-09-04', '2027-09-05', '2027-09-06']),
    def(100336, 'Thanksgiving', 2027, ['2027-11-25']),                       // Thursday only — the owner's case
    def(100337, 'Christmas Day', 2027, ['2027-12-24', '2027-12-25', '2027-12-26']),
  ];
  const row = (id, name, year, date, physId) => ({ id, name, year, date, physId, group: 'IR-South', sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' });
  S.holidays = [
    row(106051, "New Year's Day", 2027, '2027-01-01', 201), row(106052, "New Year's Day", 2027, '2027-01-02', 201), row(106053, "New Year's Day", 2027, '2027-01-03', 201),
    row(106047, 'Memorial Day', 2027, '2027-05-29', 200), row(106048, 'Memorial Day', 2027, '2027-05-30', 200), row(106049, 'Memorial Day', 2027, '2027-05-31', 200),
  ].concat(opts.noHolder ? [] : [row(106058, 'Thanksgiving', 2027, '2027-11-25', 103840)]);
  const call = (id, date, physId, callType, notes) => ({ id, date, physId, irGroup: 'South', callType, site: '', notes: notes || 'Auto' });
  S.irCalls = opts.noCalls ? [] : [
    call(106054, '2027-01-01', 201, 'weekend', "New Year's Day (Holiday)"),
    call(106050, '2027-05-28', 200, 'weekend', 'Memorial Day (Holiday)'),
    call(106079, '2027-11-19', 201, 'weekend'), call(106207, '2027-11-22', 205, 'daily'), call(106208, '2027-11-23', 200, 'daily'),
    call(106115, '2027-11-24', 205, 'daily'),
  ].concat(opts.noHolder ? [] : [call(106059, '2027-11-25', 103840, 'daily', 'Thanksgiving (Holiday)')])
    .concat([call(106103, '2027-11-26', 205, 'weekend'),                    // the weekend after Thanksgiving: a regular draw
      call(106209, '2027-11-29', 203, 'daily'), call(106210, '2027-11-30', 103840, 'daily')]);
  S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.natLangRules = [];
  S.tumorBoards = []; S.clinics = []; S.openShifts = []; S.holNeeds = {}; S.wkndNeeds = {};
  S.cfg = Object.assign({}, S.cfg, { holidayBlockGap: 3, irDailyMaxYr: 0, irWkndMaxYr: 0, irDailyMax: 0, irMax: 0, irWkndMax: 0 });
  S.nextId = Math.max(S.nextId || 0, 300000);
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
}
const BUILD = buildLive.toString();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 30, 12));                 // the day the owner reported it
  await openApp(page, '/index.html?e2e=holiday-inline');
  await launchSyntheticUser(page, 'superuser');
});

test('Import official holidays brings an existing Thursday-only Thanksgiving in line: the holder gets the weekend and that Friday\'s regular weekend call becomes holiday call', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()();
    const msgs = []; window.confirm = m => { msgs.push(String(m)); return true; }; window.alert = () => {};
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]'));
    document.getElementById('holoff-year').value = '2027';
    await importOfficialHolidays();
    const def = n => S.holidayDefs.filter(d => d.name === n).map(d => ({ year: d.year, dates: d.dates.slice().sort() }));
    const out = {
      msgs, tg: def('Thanksgiving'), ny: def("New Year's"), nyOld: def('NY'), nyd: def("New Year's Day"),
      tgRows: S.holidays.filter(h => h.name === 'Thanksgiving' && h.year === 2027).map(h => `${h.date}:${h.physId}:${h.group}`).sort(),
      wk: S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26').map(c => `${c.physId}:${c.notes}`),
      thu: S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'daily' && c.date === '2027-11-25').map(c => `${c.physId}:${c.notes}`),
      p205: S.irCalls.filter(c => c.physId === 205 && c.date === '2027-11-26').length,
      others: S.irCalls.filter(c => ['2027-11-19', '2027-11-22', '2027-11-23', '2027-11-24', '2027-11-29', '2027-11-30'].includes(c.date)).map(c => `${c.date}:${c.physId}`).sort(),
      audit: (S.auditLog || []).filter(e => /^holiday(Def)?\./.test(e.action)).map(e => ({ action: e.action, detail: e.detail })),
      flag: document.getElementById('holalign-flag').textContent.trim(),
    };
    // a second import has nothing left to do: no confirm, no change
    const n = msgs.length, snap = JSON.stringify([S.holidayDefs, S.holidays, S.irCalls]);
    await importOfficialHolidays();
    out.second = { asked: msgs.length - n, same: JSON.stringify([S.holidayDefs, S.holidays, S.irCalls]) === snap };
    return out;
  }, { BUILD });
  expect(r.tg).toEqual([{ year: 2027, dates: ['2027-11-25', '2027-11-27', '2027-11-28'] }]);
  expect(r.tgRows).toEqual(['2027-11-25:103840:IR-South', '2027-11-27:103840:IR-South', '2027-11-28:103840:IR-South']);
  expect(r.wk).toEqual(['103840:Thanksgiving (Holiday)']);                  // the weekend after Thanksgiving is the holder's
  expect(r.thu).toEqual(['103840:Thanksgiving (Holiday)']);
  expect(r.p205).toBe(0);
  expect(r.others).toEqual(['2027-11-19:201', '2027-11-22:205', '2027-11-23:200', '2027-11-24:205', '2027-11-29:203', '2027-11-30:103840']);
  expect(r.ny).toEqual([{ year: 2027, dates: ['2027-12-31', '2028-01-01', '2028-01-02'] }]);   // the one thing that was missing
  expect(r.nyOld).toEqual([{ year: 2026, dates: ['2026-12-31'] }]);         // filed under the year that is ending
  expect(r.nyd).toEqual([{ year: 2026, dates: ['2027-01-01', '2027-01-02', '2027-01-03'] }]);
  expect(r.msgs.length).toBe(1);                                            // one confirm says all of it
  expect(r.msgs[0]).toContain("New Year's: Fri Dec 31, 2027 – Sun Jan 2, 2028");
  expect(r.msgs[0]).toMatch(/Existing holidays brought in line[\s\S]*Thanksgiving 2027: add Sat–Sun Nov 27–28, 2027/);
  expect(r.msgs[0]).toMatch(/IR South: P103840[\s\S]*holds it and gets the added days/);
  expect(r.msgs[0]).toMatch(/replaces [\s\S]*P205[\s\S]*regular IR South weekend call of Fri Nov 26/);
  const imp = r.audit.find(a => a.action === 'holidayDef.importOfficial');
  expect(imp.detail.broughtInLine).toEqual(expect.arrayContaining(['Thanksgiving 2027']));
  expect(r.audit.some(a => a.action === 'holiday.align')).toBe(true);
  expect(r.flag).toBe('');                                                  // nothing out of line any more
  expect(r.second).toEqual({ asked: 0, same: true });
});

test('No holder yet (the live state): the import completes the definition, the draw then hands out the whole block, and the regular IR build leaves that weekend alone', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ noHolder: true, noCalls: true });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]'));
    document.getElementById('holoff-year').value = '2027';
    await importOfficialHolidays();
    const out = { tg: S.holidayDefs.find(d => d.name === 'Thanksgiving').dates.slice().sort() };
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
    document.getElementById('haa-year').value = '2027';
    const g = document.getElementById('haa-grp'); if (![...g.options].some(o => o.value === 'IR-South')) { const o = document.createElement('option'); o.value = 'IR-South'; o.textContent = 'IR South'; g.appendChild(o); }
    g.value = 'IR-South'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    out.notice = !!document.querySelector('#haa-box .hol-outofline');
    const a = _holRandomPreview.find(x => x.defName === 'Thanksgiving');
    out.drawDates = a ? a.dates.slice().sort() : null;
    await applyHolRandom(); await wait(100);
    const holder = (S.holidays.find(h => h.name === 'Thanksgiving' && h.year === 2027) || {}).physId;
    out.rows = S.holidays.filter(h => h.name === 'Thanksgiving' && h.year === 2027).map(h => `${h.date}:${h.physId === holder}`).sort();
    out.thu = S.irCalls.filter(c => c.irGroup === 'South' && c.date === '2027-11-25').map(c => `${c.callType}:${c.physId === holder}:${c.notes}`);
    out.wk = S.irCalls.filter(c => c.irGroup === 'South' && c.date === '2027-11-26').map(c => `${c.callType}:${c.physId === holder}:${c.notes}`);
    out.holWk = _irHolidayWeekend('2027-11-26', 'South');
    out.regularSlot = _irYearSlots('weekend', 2027, 'South').includes('2027-11-26');
    out.fridayRegularDay = !isHolidayBlackout('2027-11-26');                 // the gap Friday is a regular day
    return out;
  }, { BUILD });
  expect(r.tg).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.notice).toBe(false);
  expect(r.drawDates).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.rows).toEqual(['2027-11-25:true', '2027-11-27:true', '2027-11-28:true']);
  expect(r.thu).toEqual(['daily:true:Thanksgiving (Holiday)']);
  expect(r.wk).toEqual(['weekend:true:Thanksgiving (Holiday)']);
  expect(r.holWk).toBe(true);
  expect(r.regularSlot).toBe(false);
  expect(r.fridayRegularDay).toBe(true);
});

test('A holiday out of line is said where call is drawn and built, writes nothing, and "Fix now" fixes it in one step', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()();
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const msgs = []; window.confirm = m => { msgs.push(String(m)); return true; }; window.alert = () => {};
    const snap = () => JSON.stringify([S.holidayDefs, S.holidays, S.irCalls, S.irShifts]);
    const out = {};
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(20);
    holTab('define', document.querySelectorAll('#hol-tabs .tab')[0]); await wait(20);
    const s0 = snap(), d0 = _dirtySeq;
    renderHolDefList();
    out.flag = document.getElementById('holalign-flag').textContent.replace(/\s+/g, ' ');
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'all';
    previewHolRandom();
    out.lottery = (document.querySelector('#haa-box .hol-outofline') || {}).textContent || '';
    out.y2027 = _holAlignWarnHtml([2027]).length > 0; out.y2029 = _holAlignWarnHtml([2029]);
    out.sanity = _SANITY_CHECKS.find(c => c.id === 'holiday-weekends').fn();
    out.readOnly = snap() === s0 && _dirtySeq === d0;                        // notices and previews write nothing
    // the IR call builder says it too
    nav('ir-auto', document.querySelector('.snav-item[data-pg="ir-auto"]'));
    const yr = document.getElementById('ira-yr');
    if (![...yr.options].some(o => o.value === '2027')) { const o = document.createElement('option'); o.value = '2027'; o.textContent = '2027'; yr.appendChild(o); }
    yr.value = '2027'; document.getElementById('ira-period').value = 'month'; _iraTogglePeriodInputs();
    document.getElementById('ira-mo').value = '2027-12';
    document.getElementById('ira-type').value = 'both'; document.getElementById('ira-grp').value = 'both';
    S.iraPreview = []; previewIRAA(); await wait(250);
    for (let i = 0; i < 600 && document.getElementById('iraa-progress'); i++) await wait(50);
    await wait(100);
    out.irBox = (document.querySelector('#ira-box .hol-outofline') || {}).textContent || '';
    // Fix now
    document.querySelector('#ira-box .hol-outofline button').click();
    for (let i = 0; i < 100 && _holOutOfLine(); i++) await wait(50);
    await wait(400);
    for (let i = 0; i < 600 && document.getElementById('iraa-progress'); i++) await wait(50);
    out.confirm = msgs[msgs.length - 1] || '';
    out.tg = S.holidayDefs.find(d => d.name === 'Thanksgiving').dates.slice().sort();
    out.wk = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26').map(c => `${c.physId}:${c.notes}`);
    out.after = { plan: !!_holOutOfLine(), irBox: !!document.querySelector('#ira-box .hol-outofline'), sanity: _SANITY_CHECKS.find(c => c.id === 'holiday-weekends').fn().status };
    return out;
  }, { BUILD });
  expect(r.flag).toMatch(/Thanksgiving 2027 is defined without Sat–Sun Nov 27–28, 2027/);
  expect(r.flag).toMatch(/“NY” \(Thu Dec 31, 2026\) is filed under 2027, not 2026/);
  expect(r.lottery).toMatch(/Thanksgiving 2027 is defined without Sat–Sun Nov 27–28, 2027[\s\S]*Fix now/);
  expect(r.y2027).toBe(true);
  expect(r.y2029).toBe('');                                                 // a year nothing touches: no notice
  expect(r.sanity.status).toBe('warn');
  expect(r.sanity.detail).toContain('Thanksgiving 2027 lacks Sat–Sun Nov 27–28, 2027');
  expect(r.readOnly).toBe(true);
  expect(r.irBox).toMatch(/Thanksgiving 2027 is defined without[\s\S]*regular call[\s\S]*Fix now/);
  expect(r.confirm).toMatch(/Thanksgiving 2027: add Sat–Sun Nov 27–28, 2027/);
  expect(r.tg).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.wk).toEqual(['103840:Thanksgiving (Holiday)']);
  expect(r.after).toEqual({ plan: false, irBox: false, sanity: 'ok' });
});

test('Holiday Auto-Assign reaches the IR calendar for every IR group, not only North and South', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ noCalls: true, extraPhys: [[900, 'W1', 'Western', 1, { irSitePrim: 'Fran-Western' }]] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    S.holidayDefs = [{ id: 1, name: 'Labor Day', year: 2028, dates: ['2028-09-02', '2028-09-03', '2028-09-04'], drSlots: 0, irSlotsByGroup: { Western: 1 }, notes: 'Official' },
      { id: 2, name: 'Thanksgiving', year: 2028, dates: ['2028-11-23', '2028-11-25', '2028-11-26'], drSlots: 0, irSlotsByGroup: { Western: 1 }, notes: 'Official' }];
    S.holidays = [];
    _isRestoring = false;
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]'));
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
    document.getElementById('haa-year').value = '2028';
    const g = document.getElementById('haa-grp'); if (![...g.options].some(o => o.value === 'IR-Western')) { const o = document.createElement('option'); o.value = 'IR-Western'; o.textContent = 'IR Western'; g.appendChild(o); }
    g.value = 'IR-Western';
    previewHolRandom();
    const drawn = _holRandomPreview.map(a => `${a.defName}:${a.group}:${a.physId}`).sort();
    await applyHolRandom(); await wait(100);
    return { drawn, rows: S.holidays.length,
      calls: S.irCalls.filter(c => c.irGroup === 'Western').map(c => `${c.date}:${c.callType}:${c.physId}:${c.notes}`).sort() };
  }, { BUILD });
  expect(r.drawn).toEqual(['Labor Day:IR-Western:900', 'Thanksgiving:IR-Western:900']);
  expect(r.rows).toBe(6);
  expect(r.calls).toEqual(['2028-09-01:weekend:900:Labor Day (Holiday)', '2028-11-23:daily:900:Thanksgiving (Holiday)', '2028-11-24:weekend:900:Thanksgiving (Holiday)']);
});

test('Reset All and Reset Month in the IR Call Builder leave holiday call alone; a leftover "(Holiday)" call with no assignment behind it is cleared', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()();
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    const asked = []; window._rsConfirm = async o => { asked.push(String(o.title) + ' | ' + String(o.bodyHtml).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')); return true; };
    _isRestoring = true;
    S.irCalls.push({ id: 999001, date: '2027-11-18', physId: 205, irGroup: 'South', callType: 'daily', site: '', notes: 'Veterans Day (Holiday)' });   // a leftover: nothing assigns it
    _isRestoring = false;
    nav('ir-list', document.querySelector('.snav-item[data-pg="ir-list"]')); await wait(30);
    const mo = document.getElementById('irl-mo'); if (mo) mo.value = '2027-11';
    const before = S.irCalls.length;
    await clearIRCalls('month'); await wait(30);
    const nov = S.irCalls.filter(c => c.date.startsWith('2027-11')).map(c => `${c.date}:${c.physId}:${c.notes}`).sort();
    const afterMonth = S.irCalls.length;
    await clearIRCalls(); await wait(30);
    const all = S.irCalls.map(c => `${c.date}:${c.callType}:${c.physId}:${c.notes}`).sort();
    const again = asked.length; await clearIRCalls(); await wait(30);
    return { before, afterMonth, nov, all, asked, askedAgain: asked.length - again,
      audit: (S.auditLog || []).filter(e => e.action === 'irCall.clear').map(e => e.detail) };
  }, { BUILD });
  expect(r.nov).toEqual(['2027-11-25:103840:Thanksgiving (Holiday)']);       // the month keeps its holiday call only
  expect(r.afterMonth).toBe(r.before - 8);                                   // 7 regular + the leftover
  expect(r.all).toEqual(['2027-01-01:weekend:201:New Year\'s Day (Holiday)', '2027-05-28:weekend:200:Memorial Day (Holiday)', '2027-11-25:daily:103840:Thanksgiving (Holiday)']);
  expect(r.asked[0]).toMatch(/Delete 8 IR calls\? \|[\s\S]*1 holiday call stays/);
  expect(r.askedAgain).toBe(0);                                              // nothing regular left: no dialog
  expect(r.audit[0]).toMatchObject({ count: 8, holidayCallsKept: 1, leftoverHolidayCalls: 1 });
});

test('Deleting a holiday assignment leaves an audit entry', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()();
    window._rsConfirm = async () => true; window.confirm = () => true;
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]'));
    await deleteHoliday(106058);
    return { left: S.holidays.filter(h => h.id === 106058).length, call: S.irCalls.filter(c => c.date === '2027-11-25').length,
      audit: (S.auditLog || []).filter(e => e.action === 'holiday.delete').map(e => e.detail) };
  }, { BUILD });
  expect(r.left).toBe(0);
  expect(r.call).toBe(0);
  // rs-v144: ✕ acts on the holder's whole block by default, so the audit entry also names every assignment and
  // date that went and the scope (here the block is this one Thursday row).
  expect(r.audit).toEqual([{ id: 106058, ids: [106058], name: 'Thanksgiving', year: 2027, date: '2027-11-25', dates: ['2027-11-25'], physId: 103840, group: 'IR-South', scope: 'one date' }]);
});

// Runs in the page: Holiday Call → Auto-Assign for one year and pool; returns what was drawn.
async function drawHol(year, grp) {
  const wait = ms => new Promise(res => setTimeout(res, ms));
  nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]'));
  holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
  document.getElementById('haa-year').value = String(year);
  const g = document.getElementById('haa-grp'); if (![...g.options].some(o => o.value === grp)) { const o = document.createElement('option'); o.value = grp; o.textContent = grp; g.appendChild(o); }
  g.value = grp; document.getElementById('haa-mode').value = 'weighted';
  previewHolRandom();
  return { drawn: _holRandomPreview.map(a => `${a.defName}:${a.group}:${a.physId}`).sort(), box: document.getElementById('haa-box').textContent.replace(/\s+/g, ' '),
    apply: document.getElementById('haa-apply-wrap').style.display !== 'none' };
}
const DRAW = drawHol.toString();

test('The draw leaves a holiday that is already over alone: only what is still to come is drawn, and the calls worked on the past holiday stay', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD, DRAW }) => {
    new Function('return ' + BUILD)()({ noCalls: true });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const draw = new Function('return ' + DRAW)();
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    const slots = { drSlots: 0, irSlotsByGroup: { South: 1 } };
    S.holidayDefs = [Object.assign({ id: 1, name: 'Labor Day', year: 2026, dates: ['2026-09-05', '2026-09-06', '2026-09-07'], notes: 'Official' }, slots),
      Object.assign({ id: 2, name: 'Christmas Day', year: 2026, dates: ['2026-12-25', '2026-12-26', '2026-12-27'], notes: 'Official' }, slots)];
    S.holidays = [];
    S.irCalls = [{ id: 801, date: '2026-09-04', physId: 205, irGroup: 'South', callType: 'weekend', site: '', notes: 'Auto' }];   // worked that weekend
    _isRestoring = false;
    const d = await draw(2026, 'IR-South');
    await applyHolRandom(); await wait(100);
    const out = { names: d.drawn.map(x => x.split(':')[0]), box: d.box, sep: S.irCalls.filter(c => c.date === '2026-09-04').map(c => `${c.physId}:${c.notes}`),
      rows: [...new Set(S.holidays.map(h => h.name))] };
    // a year whose holidays are all over: nothing to draw, nothing to apply
    _isRestoring = true; S.holidayDefs = S.holidayDefs.filter(x => x.id === 1); S.holidays = []; _isRestoring = false;
    const d2 = await draw(2026, 'IR-South');
    out.over = { drawn: d2.drawn, box: d2.box, apply: d2.apply };
    return out;
  }, { BUILD, DRAW });
  expect(r.names).toEqual(['Christmas Day']);
  expect(r.box).toMatch(/Already over — not drawn: Labor Day/);
  expect(r.sep).toEqual(['205:Auto']);                                       // the call that was worked is untouched
  expect(r.rows).toEqual(['Christmas Day']);
  expect(r.over.drawn).toEqual([]);
  expect(r.over.box).toMatch(/Every 2026 holiday is already over/);
  expect(r.over.apply).toBe(false);
});

test('The draw does not put a second physician on a day another holiday definition already holds for the pool (this season\'s New Year\'s)', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD, DRAW }) => {
    new Function('return ' + BUILD)()({ noCalls: true });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const draw = new Function('return ' + DRAW)();
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    const slots = { drSlots: 0, irSlotsByGroup: { South: 1 } };
    S.holidayDefs = [Object.assign({ id: 1, name: "New Year's Eve", year: 2026, dates: ['2026-12-31'], notes: 'Practice holiday' }, slots),
      Object.assign({ id: 2, name: 'NY', year: 2026, dates: ['2026-12-31'], notes: '' }, slots),                    // as "Bring in line" files it
      Object.assign({ id: 3, name: "New Year's Day", year: 2026, dates: ['2027-01-01', '2027-01-02', '2027-01-03'], notes: 'Official' }, slots)];
    S.holidays = [{ id: 51, name: "New Year's Eve", year: 2026, date: '2026-12-31', physId: 201, group: 'IR-South', sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' }];
    S.irCalls = [{ id: 802, date: '2026-12-31', physId: 201, irGroup: 'South', callType: 'daily', site: '', notes: "New Year's Eve (Holiday)" }];
    _isRestoring = false;
    const d = await draw(2026, 'IR-South');
    await applyHolRandom(); await wait(100);
    return { names: d.drawn.map(x => x.split(':')[0]), box: d.box,
      dec31: S.irCalls.filter(c => c.date === '2026-12-31' && c.irGroup === 'South').map(c => `${c.physId}:${c.notes}`),
      holders: [...new Set(S.holidays.filter(h => h.date === '2026-12-31').map(h => h.physId))] };
  }, { BUILD, DRAW });
  expect(r.names).toEqual(["New Year's Day"]);                                // Jan 1–3 is another call slot: drawn as usual
  expect(r.box).toMatch(/Not drawn again[\s\S]*NY \[IR South\][\s\S]*P201[\s\S]*New Year's Eve/);
  expect(r.dec31).toEqual(["201:New Year's Eve (Holiday)"]);                  // who is assigned keeps the call
  expect(r.holders).toEqual([201]);
});

test('The draw counts time off over the whole IR call a holiday creates: off on the gap Friday (or the Monday) of the holiday weekend rules a physician out', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD, DRAW }) => {
    new Function('return ' + BUILD)()({ noHolder: true, noCalls: true });
    const draw = new Function('return ' + DRAW)();
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    S.holidayDefs = [{ id: 1, name: 'Thanksgiving', year: 2027, dates: ['2027-11-25', '2027-11-27', '2027-11-28'], drSlots: 0, irSlotsByGroup: { South: 1 }, notes: 'Official' }];
    S.holidays = [];
    // everyone in South but 203 is off on the Friday after Thanksgiving or the Monday after the weekend — not on a block date
    S.vacations = [[200, '2027-11-26'], [201, '2027-11-26'], [205, '2027-11-29'], [206, '2027-11-26'], [103840, '2027-11-29']]
      .map(([physId, d], i) => ({ id: 700 + i, physId, start: d, end: d, type: 'vacation', status: 'approved', notes: '' }));
    _isRestoring = false;
    if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    const away = [200, 201, 205, 206, 103840].map(id => _awayDays(id).has(id === 205 || id === 103840 ? '2027-11-29' : '2027-11-26'));
    const picks = new Set();
    for (let i = 0; i < 15; i++) { const d = await draw(2027, 'IR-South'); d.drawn.forEach(x => picks.add(x)); }
    return { away, picks: [...picks], cover: _holIRCoverDays(['2027-11-25', '2027-11-27', '2027-11-28']).sort() };
  }, { BUILD, DRAW });
  expect(r.away).toEqual([true, true, true, true, true]);                    // the fixture's time off is seen by the app
  expect(r.cover).toEqual(['2027-11-25', '2027-11-26', '2027-11-27', '2027-11-28', '2027-11-29']);
  expect(r.picks).toEqual(['Thanksgiving:IR-South:203']);
});
