// rs-v144, package 2 (part 2 of 2) — every IR view and report knows holiday blocks, and says the same thing as the
// Holiday Call page. Audit ids (rs-v140 deep check):
//  • F04 / A1-16 / a2-F4  Unfilled Slots never listed an IR holiday that nobody holds.
//  • F05                  All Call workbook → Open slots listed open IR holiday call, never open DR holiday call.
//  • F22                  All Call workbook: a block with a hole was exported From first date To last date.
//  • F11 / a2-F12         My Schedule's Month grid and List hid the holder's Fri→Mon holiday IR call.
//  • F12                  Shift Tally counted holiday IR call as regular IR call, and New Year's 2027 in 2027 AND 2028.
//  • a2-F5                a weekday holiday was nobody's call in a pool the holiday gives no slot.
//  • a2-F6                the weekend target (FTE Monitor, Rebalance "Current Distribution") counted block weekends.
//  • A1-13                a new block over regular IR call of a pool nobody holds yet: the confirm did not name it.
// Every test fails on rs-v141 (the release before).
const { test, expect } = require('@playwright/test');
const { DEFS, ROWS, NORTH, SRC, boot } = require('./holiday-v144-p2-lib');
const { openApp, launchSyntheticUser } = require('./helpers');

const PRELUDE = `
  const F = {}; for (const k of Object.keys(SRC)) F[k] = new Function('return ' + SRC[k])();
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const asked = [], said = [];
  let answer = () => true;
  window.confirm = m => { asked.push(String(m)); return !!answer(String(m)); };
  window.alert = m => { said.push(String(m)); };
  window.prompt = (m, d) => d;
  _rsConfirm = async () => true; _notify = async () => {};
  const T = s => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const sheetsOf = year => { const sheets = {}; const keep = window._xlsxDownload; window._xlsxDownload = (name, list) => { sheets[name] = list; };
    try { exportAllCallWorkbook(String(year)); } finally { window._xlsxDownload = keep; }
    const wb = sheets['All_Call_' + year] || []; return name => (wb.find(s => s.name === name) || { rows: [] }).rows; };
`;
const run = (page, body, extra) => page.evaluate(new Function('args', `return (async ({ SRC, DEFS, ROWS, NORTH, X }) => { ${PRELUDE} ${body} })(args);`), { SRC, DEFS, ROWS, NORTH, X: extra || null });

// The a3 practice: Thanksgiving 2027 held by IR South (203) only; DR (10 slots) and IR North are open; Labor Day open everywhere.
const A3_TG_SOUTH = `
  F.a3Build({ withOldNY: false });
  F.a3Hold('Thanksgiving', 2027, 203, 'IR-South');
  _resyncAllHolidaysCore(); _markDateIdxDirty();
`;

test('F04 / A1-16 / a2-F4: Unfilled Slots lists an IR holiday nobody holds — one row per pool with a slot and per block, with its real dates', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    ${A3_TG_SOUTH}
    const uf = _scanUnfilled({ fromYM: '2027-09', months: 3 });
    const ir = uf.filter(x => x.cat === 'holiday' && x.group !== 'DR').map(x => x.date + ' | ' + x.group + ' | ' + x.shift + ' | ' + x.detail);
    const out = { ir, laborDR: uf.filter(x => x.cat === 'holiday' && x.group === 'DR' && x.date >= '2027-09-04' && x.date <= '2027-09-06').length,
      regularWeekendListed: uf.some(x => x.cat === 'irwknd' && x.date === '2027-09-10' && x.group === 'North') };
    // the group filter
    out.north = _scanUnfilled({ fromYM: '2027-09', months: 3, cat: 'holiday', group: 'North' }).map(x => x.group + ' ' + x.date);
    out.drOnly = [...new Set(_scanUnfilled({ fromYM: '2027-09', months: 3, cat: 'holiday', group: 'DR' }).map(x => x.group))];
    // New Year's 2027 (Fri Dec 31, 2027 + Sat–Sun Jan 1–2, 2028) seen from January: the real dates, both years
    out.jan = _scanUnfilled({ fromYM: '2028-01', months: 1, cat: 'holiday', group: 'South' }).map(x => x.date + ' | ' + x.detail);
    // the page
    nav('unfilled', document.querySelector('.snav-item[data-pg="unfilled"]')); await wait(40);
    document.getElementById('uf-mo').value = '2027-09'; document.getElementById('uf-range').value = '3';
    document.getElementById('uf-cat').value = 'holiday'; document.getElementById('uf-grp').value = ''; renderUnfilled._all = true; renderUnfilled(); await wait(30);
    out.page = [...document.querySelectorAll('#uf-list tbody tr')].map(tr => T(tr.textContent)).filter(t => /IR (North|South)/.test(t));
    return out;
  `);
  expect(r.regularWeekendListed).toBe(true);                     // control
  expect(r.laborDR).toBe(30);                                    // control: DR holiday gaps (10 slots × 3 dates), as before
  // rs-v141: no IR row at all — the scan read h.group on the definition, which definitions do not have
  expect(r.ir).toEqual([
    '2027-09-04 | North | holiday: Labor Day | IR North · Sat–Mon Sep 4–6, 2027 — nobody holds it',
    '2027-09-04 | South | holiday: Labor Day | IR South · Sat–Mon Sep 4–6, 2027 — nobody holds it',
    '2027-11-25 | North | holiday: Thanksgiving | IR North · Thu Nov 25 + Sat–Sun Nov 27–28, 2027 — nobody holds it',
  ]);
  expect(r.north).toEqual(['North 2027-09-04', 'North 2027-11-25']);
  expect(r.drOnly).toEqual(['DR']);
  expect(r.jan).toEqual(['2028-01-01 | IR South · Fri Dec 31, 2027 – Sun Jan 2, 2028 — nobody holds it']);
  expect(r.page.length).toBe(3);
  expect(r.page[2]).toMatch(/2027-11-25.*holiday: Thanksgiving.*IR North · Thu Nov 25 \+ Sat–Sun Nov 27–28, 2027 — nobody holds it/);
});

test('F04: Unfilled Slots lists a holder of only part of a block, and does not list a pool whose call is held through another holiday (live rows, this season)', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    const out = {};
    // a holder of Thursday only (Thanksgiving 2027 = Thu + Sat–Sun)
    F.buildLive({ tg: 'block', tgHolder: null, north: NORTH }, DEFS, ROWS);
    _isRestoring = true; S.holidays.push({ id: 996001, year: 2027, name: 'Thanksgiving', date: '2027-11-25', physId: 103840, group: 'IR-South', notes: 'Auto-lottery (weighted)' }); _isRestoring = false;
    _resyncAllHolidaysCore(); _markDateIdxDirty();
    out.partial = _scanUnfilled({ fromYM: '2027-11', months: 1, cat: 'holiday' }).filter(x => x.group !== 'DR').map(x => x.date + ' | ' + x.group + ' | ' + x.detail);
    // the live rows, December 2026 – January 2027: IR North holds Dec 31 (26392, "New Year's Eve") and nothing else
    F.buildLive({ tg: 'thu', tgHolder: null }, DEFS, ROWS);
    const uf = _scanUnfilled({ fromYM: '2026-12', months: 2, cat: 'holiday' }).filter(x => x.group !== 'DR');
    out.live = uf.map(x => x.date + ' | ' + x.group + ' | ' + x.shift + ' | ' + x.detail);
    return out;
  `);
  // rs-v141: [] — a pool held in part read as covered everywhere, and nothing was listed
  expect(r.partial).toEqual(['2027-11-27 | South | IR South · S103840, T holds Thu Nov 25 only — nobody is on holiday call for Sat–Sun Nov 27–28, 2027']);
  // North's open Christmas and New Year's Day blocks are listed; "NY" (Dec 31, 2026) is not — North's Dec 31 is held
  // through "New Year's Eve", South's through both; South's Christmas Day and New Year's Day are held
  expect(r.live).toEqual([
    '2026-12-25 | North | holiday: Christmas Day | IR North · Fri–Sun Dec 25–27, 2026 — nobody holds it',
    "2027-01-01 | North | holiday: New Year's Day | IR North · Fri–Sun Jan 1–3, 2027 — nobody holds it",
  ]);
});

test('F05: All Call workbook → Open slots lists open DR holiday call, per holiday and per subspecialty × Day / Swing', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    ${A3_TG_SOUTH}
    // Thanksgiving: Neuro Day held by 301, General Day by 304 and 305 (of 4); General Swing by 307 for Thursday only
    F.a3Hold('Thanksgiving', 2027, 301, 'DR', { sub: 'Neuroradiology', wshift: 'day' });
    [304, 305].forEach(p => F.a3Hold('Thanksgiving', 2027, p, 'DR', { wshift: 'day' }));
    _isRestoring = true; S.holidays.push({ id: 996101, year: 2027, name: 'Thanksgiving', date: '2027-11-25', physId: 307, group: 'DR', sub: '', wshift: 'swing', notes: 'Auto-lottery (weighted)' }); _isRestoring = false;
    const open = sheetsOf(2027)('Open slots').slice(1);
    const dr = open.filter(row => /^DR holiday call/.test(row[2]));
    const out = { labor: dr.filter(row => row[0] === '2027-09-04').map(row => row.join(' | ')), tg: dr.filter(row => row[0] === '2027-11-25').map(row => row.join(' | ')),
      holidays: [...new Set(dr.map(row => String(row[4]).split(' (')[0]))], irLabor: open.filter(row => row[0] === '2027-09-03' && /IR holiday/.test(row[2])).length };
    // New Year's 2027 (Dec 31, 2027 + Jan 1–2, 2028) belongs to 2027's workbook, not to 2028's
    out.ny2028 = sheetsOf(2028)('Open slots').slice(1).filter(row => /^DR holiday call/.test(row[2])).length;
    // flat mode (no Holiday Call Needs): one row per holiday against "DR Call Slots"
    _isRestoring = true; S.holNeeds = {}; _isRestoring = false;
    out.flat = sheetsOf(2027)('Open slots').slice(1).filter(row => /^DR holiday call/.test(row[2]) && row[0] === '2027-09-04').map(row => row.join(' | '));
    return out;
  `);
  expect(r.irLabor).toBe(2);                                     // control: the IR rows were there already
  // rs-v141: no DR holiday row at all
  expect(r.labor).toEqual([
    '2027-09-04 | Sat–Mon | DR holiday call · Day | General | Labor Day (Sat–Mon Sep 4–6, 2027): 4 of 4 not assigned yet — Holiday Call tab',
    '2027-09-04 | Sat–Mon | DR holiday call · Swing | General | Labor Day (Sat–Mon Sep 4–6, 2027): 4 of 4 not assigned yet — Holiday Call tab',
    '2027-09-04 | Sat–Mon | DR holiday call · Day | Neuroradiology | Labor Day (Sat–Mon Sep 4–6, 2027): 1 of 1 not assigned yet — Holiday Call tab',
    '2027-09-04 | Sat–Mon | DR holiday call · Swing | Neuroradiology | Labor Day (Sat–Mon Sep 4–6, 2027): 1 of 1 not assigned yet — Holiday Call tab',
  ]);
  expect(r.tg).toEqual([
    '2027-11-25 | Thu + Sat–Sun | DR holiday call · Day | General | Thanksgiving (Thu Nov 25 + Sat–Sun Nov 27–28, 2027): 2 of 4 not assigned yet — Holiday Call tab',
    '2027-11-25 | Thu + Sat–Sun | DR holiday call · Swing | General | Thanksgiving (Thu Nov 25 + Sat–Sun Nov 27–28, 2027): 3 of 4 not assigned yet; held only in part by D307, T (lacks Sat–Sun Nov 27–28) — Holiday Call tab',
    '2027-11-25 | Thu + Sat–Sun | DR holiday call · Swing | Neuroradiology | Thanksgiving (Thu Nov 25 + Sat–Sun Nov 27–28, 2027): 1 of 1 not assigned yet — Holiday Call tab',
  ]);
  expect(r.holidays).toEqual(['Memorial Day', 'Independence Day', 'Labor Day', 'Thanksgiving', 'Christmas Day', "New Year's"]);
  expect(r.ny2028).toBe(0);
  expect(r.flat).toEqual(['2027-09-04 | Sat–Mon | DR holiday call | DR | Labor Day (Sat–Mon Sep 4–6, 2027): 1 of 1 not assigned yet — Holiday Call tab']);
});

test('F22: All Call workbook — a block with a hole is one row per run of consecutive days, never From first date To last date', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    ${A3_TG_SOUTH}
    F.a3Hold('Thanksgiving', 2027, 301, 'DR', { sub: 'Neuroradiology', wshift: 'day' });
    F.a3Hold('Labor Day', 2027, 302, 'DR', { sub: 'Neuroradiology', wshift: 'swing' });      // a block with no hole: one row
    const sheet = sheetsOf(2027);
    const hol = sheet('Holiday call'), H = hol[0];
    const rows = hol.slice(1).filter(x => x[3] === 'DR holiday call');
    const days = (a, b) => { const o = []; for (let d = a; d <= b; d = addDays(d, 1)) o.push(d); return o; };
    const tot = sheet('Totals by physician'), TH = tot[0];
    return { header: H.slice(0, 3), tg: rows.filter(x => /Thanksgiving/.test(x[4])).map(x => [x[0], x[1], x[2], x[8]]), labor: rows.filter(x => /Labor Day/.test(x[4])).map(x => [x[0], x[1], x[2], x[8]]),
      inRanges: rows.filter(x => /Thanksgiving/.test(x[4])).flatMap(x => days(x[0], x[1])),
      allSheet: sheet('All call').slice(1).filter(x => x[3] === 'DR holiday call' && /Thanksgiving/.test(x[4])).length,
      blocks301: tot.find(x => /D301/.test(x[0]))[TH.indexOf('DR holiday blocks')] };
  `);
  expect(r.header).toEqual(['From', 'To', 'Days']);
  // rs-v141: one row From 2027-11-25 To 2027-11-28 — the range took in Fri Nov 26, a regular day nobody holds
  expect(r.tg).toEqual([
    ['2027-11-25', '2027-11-25', 'Thu', 'Auto-lottery (weighted) · Part 1 of 2 of one holiday call: Thu Nov 25 + Sat–Sun Nov 27–28, 2027'],
    ['2027-11-27', '2027-11-28', 'Sat–Sun', 'Auto-lottery (weighted) · Part 2 of 2 of one holiday call: Thu Nov 25 + Sat–Sun Nov 27–28, 2027'],
  ]);
  expect(r.inRanges, 'dates between From and To of the DR Thanksgiving rows').toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.labor).toEqual([['2027-09-04', '2027-09-06', 'Sat–Mon', 'Auto-lottery (weighted)']]);
  expect(r.allSheet).toBe(2);
  expect(r.blocks301, 'it is still ONE holiday call in the totals').toBe(1);
});

test('F11 / a2-F12: My Schedule of the IR holder — the Month grid and the List show the Fri→Mon holiday call, labelled as holiday call; the regular-call tile does not count it', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page, [2027, 10, 22]);                               // Mon Nov 22, 2027
  const r = await run(page, `
    ${A3_TG_SOUTH}
    _isRestoring = true; S.irCalls.push({ id: 996201, physId: 203, date: '2027-11-12', callType: 'weekend', irGroup: 'South', site: 'STFS', notes: 'Auto' }); _isRestoring = false; _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
    CU.physId = 203;
    try { localStorage.setItem('rs.mysched.focusDate', '2027-11-26'); localStorage.setItem('rs.mysched.view', 'month'); } catch (_) {}
    nav('my-schedule', document.querySelector('.snav-item[data-pg="my-schedule"]')); document.getElementById('my-mo').value = '2027-11'; renderMySched(); await wait(30);
    const grid = {}, titles = {};
    document.querySelectorAll('#mysched-grid-section .cal-day').forEach(c => { const n = T(c.querySelector('.cal-num') && c.querySelector('.cal-num').textContent); if (n) { grid[n] = [...c.querySelectorAll('.ev')].map(e => T(e.textContent)); titles[n] = [...c.querySelectorAll('.ev.ms-holcall')].map(e => e.getAttribute('title')); } });
    const tile = [...document.querySelectorAll('#my-content .met')].map(m => T(m.textContent)).find(t => /^IR Calls/.test(t));
    return { call: S.irCalls.filter(c => c.physId === 203 && c.date === '2027-11-26').map(c => c.callType + ':' + c.notes),
      thu: grid[25], fri: grid[26], sat: grid[27], sun: grid[28], mon: grid[29], tue: grid[30], regularFri: grid[12], friTitle: titles[26],
      list: [...document.querySelectorAll('#mysched-list-section tbody tr')].map(tr => [...tr.children].map(td => T(td.textContent)).join(' | ')),
      next7: [...document.querySelectorAll('#my-content .ms-day')].map(m => T(m.textContent)).find(t => /Nov 26/.test(t)),
      day: T(document.getElementById('mysched-day-section').textContent), tile };
  `);
  expect(r.call).toEqual(['weekend:Thanksgiving (Holiday)']);       // 203 carries IR South's call Fri Nov 26 → Mon Nov 29
  // rs-v141: Fri and Mon were empty cells, and the List had no Nov 26 row
  expect(r.fri).toEqual(['🏖 ▶ Holiday Call Thanksgiving IR South · Fri→Mon']);
  expect(r.friTitle).toEqual(['Holiday call — Thanksgiving (IR South), Fri Nov 26 → Mon Nov 29']);
  expect(r.sat).toEqual(['🏖 Holiday Call Thanksgiving IR South · Fri→Mon']);       // no second, bare holiday mark
  expect(r.sun).toEqual(['🏖 Holiday Call Thanksgiving IR South · Fri→Mon']);
  expect(r.mon).toEqual(['🏖 Holiday Call Thanksgiving IR South · Fri→Mon']);
  expect(r.tue).toEqual([]);
  expect(r.thu.filter(t => /Holiday Call/.test(t))).toEqual(['🏖 Holiday Call Thanksgiving IR South']);
  expect(r.thu.filter(t => t === '🏖')).toEqual([]);
  expect(r.regularFri.filter(t => /Wknd Call/.test(t)).length).toBe(1);             // a regular weekend is drawn as before
  expect(r.list, 'List view of the week').toContain('2027-11-26 | Holiday call: IR weekend (Fri→Mon) | STFS | Thanksgiving · South');
  expect(r.list).toContain('2027-11-25 | Holiday call: IR daily |  | Thanksgiving · South');
  expect(r.next7).toContain('IR Weekend call — holiday call (Thanksgiving)');
  expect(r.day).toContain('holiday call (Thanksgiving)');
  // the regular-call tile: 1 regular weekend this year, 1 this month — the holiday calls are not in it
  expect(r.tile).toMatch(/^IR Calls ?1(\/\d+)? ?2027 · 1 this month$/);
});

test('F12: Shift Tally — holiday IR call is not regular IR call, and New Year\'s 2027 is one holiday of 2027 and none of 2028', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page, [2027, 10, 22]);
  const r = await run(page, `
    F.a3Build({});
    F.a3Hold("New Year's", 2027, 26388, 'IR-North');            // Fri Dec 31, 2027 + Sat–Sun Jan 1–2, 2028
    F.a3Hold('Thanksgiving', 2027, 203, 'IR-South');
    F.a3Hold("New Year's Day", 2027, 201, 'IR-South');           // the live rows: Jan 1–3, 2027, still filed under 2027
    _isRestoring = true; S.irCalls.push({ id: 996301, physId: 203, date: '2027-11-12', callType: 'weekend', irGroup: 'South', site: 'STFS', notes: 'Auto' }); _isRestoring = false;
    _resyncAllHolidaysCore(); _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
    const pick = (t, id) => t[id] ? { ircD: t[id].ircD, ircW: t[id].ircW, hol: t[id].hol } : null;
    const t26 = _tallyCompute('2026-01-01', '2026-12-31'), t27 = _tallyCompute('2027-01-01', '2027-12-31'), t28 = _tallyCompute('2028-01-01', '2028-12-31');
    return { n27: pick(t27, 26388), n28: pick(t28, 26388), s27: pick(t27, 203), nyd26: pick(t26, 201), nyd27: pick(t27, 201),
      counter: { y2027: _holBlockCount(26388, 'IR-North', 2027), y2028: _holBlockCount(26388, 'IR-North', 2028), nyd2026: _holBlockCount(201, 'IR-South', 2026) },
      regular: { n: _irCallYearCount(26388, 'weekend', 2027), s: _irCallYearCount(203, 'weekend', 2027) } };
  `);
  expect(r.regular).toEqual({ n: 0, s: 1 });                                   // the builders' counters
  expect(r.counter).toEqual({ y2027: 1, y2028: 0, nyd2026: 1 });               // the Holiday Counter
  // rs-v141: n27 {ircD 0, ircW 1, hol 1} (the holiday weekend also a regular "IR Wknd"), n28 {…, hol 1}
  expect(r.n27, 'Shift Tally 2027 for the New Year\'s 2027 holder').toEqual({ ircD: 0, ircW: 0, hol: 1 });
  expect(r.n28 ? r.n28.hol : 0, 'Shift Tally 2028 "Holiday" for the same holder').toBe(0);
  expect(r.s27, 'a regular weekend still counts; the Thanksgiving calls do not').toEqual({ ircD: 0, ircW: 1, hol: 1 });
  // Jan 1–3, 2027 is the New Year's of 2026, as the Counter files it
  expect(r.nyd26 ? r.nyd26.hol : 0).toBe(1);
  expect(r.nyd27 ? r.nyd27.hol : 0).toBe(0);
});

test('a2-F5: a weekday holiday in a pool the holiday gives no slot is a regular call day for that pool — in the slot list, the builder and Unfilled Slots', async ({ page }) => {
  test.setTimeout(240000);
  await boot(page);
  const r = await run(page, `
    // Western has no members and no holiday slot; three physicians list it as a pool they also take call for
    F.buildLive({ tg: 'block', tgHolder: 103840, north: NORTH, phys: list => { [203, 205, 26388].forEach(id => { list.find(p => p.id === id).irCallPools = ['Western']; }); } }, DEFS, ROWS);
    // weekday cover from those lists: the Settings switch "each pool covers its own weekdays" (rs-v142, on by
    // default) keeps weekday call inside each pool, so it is off here, as in call-pools.spec.js
    S.cfg.irDailyOwnPool = false;
    const out = {};
    const tg = S.holidayDefs.find(d => d.name === 'Thanksgiving' && d.year === 2027);
    out.westernSlot = _irHolSlotsFor(tg, 'Western');
    out.weekend = { Western: _irHolidayWeekend('2027-11-26', 'Western'), South: _irHolidayWeekend('2027-11-26', 'South') };
    out.weekday = typeof _irHolidayWeekday === 'function' ? { Western: _irHolidayWeekday('2027-11-25', 'Western'), South: _irHolidayWeekday('2027-11-25', 'South'), any: _irHolidayWeekday('2027-11-25') } : null;
    out.thuInSlots = { Western: _irYearSlots('daily', 2027, 'Western').includes('2027-11-25'), South: _irYearSlots('daily', 2027, 'South').includes('2027-11-25') };
    out.unfilledBefore = _scanUnfilled({ fromYM: '2027-11', months: 1, cat: 'ircall' }).filter(x => x.date === '2027-11-25').map(x => x.group);
    await F.iraa(2027, 'month', '2027-11', 'both', 'both'); await F.iraaApply();
    const W = (kind, d) => S.irCalls.filter(c => c.irGroup === 'Western' && c.callType === kind && c.date === d).length;
    out.western = { wed: W('daily', '2027-11-24'), thu: W('daily', '2027-11-25'), wk: W('weekend', '2027-11-26') };
    out.southThu = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'daily' && c.date === '2027-11-25').map(c => c.physId + ':' + c.notes);
    out.unfilledAfter = _scanUnfilled({ fromYM: '2027-11', months: 1, cat: 'ircall' }).filter(x => x.date === '2027-11-25').map(x => x.group);
    return out;
  `);
  expect(r.westernSlot).toBe(0);                          // the holiday asks nothing of Western: nobody is ever drawn for it
  expect(r.weekend).toEqual({ Western: false, South: true });      // its weekend was regular call for Western already
  expect(r.weekday).toEqual({ Western: false, South: true, any: true });
  // rs-v141: Thu Nov 25 was in no slot list of Western, got no caller, and no report said so
  expect(r.thuInSlots).toEqual({ Western: true, South: false });
  expect(r.unfilledBefore).toEqual(['Western']);
  expect(r.western).toEqual({ wed: 1, thu: 1, wk: 1 });
  expect(r.southThu).toEqual(['103840:Thanksgiving (Holiday)']);   // South's Thursday stays holiday call
  expect(r.unfilledAfter).toEqual([]);
});

test('a2-F6: the weekend-call target (FTE Monitor, Rebalance "Current Distribution") adds up to the regular weekends — block weekends are not in it', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'block', tgHolder: 103840, north: NORTH }, DEFS, ROWS);
    const months = Array.from({ length: 12 }, (_, i) => '2027-' + String(i + 1).padStart(2, '0'));
    const mem = S.physicians.filter(p => p.irFte > 0 && p.irGroup === 'South');
    const sum = f => Math.round(mem.reduce((s, p) => s + f(p), 0) * 1000) / 1000;
    const wk = _irYearSlots('weekend', 2027, 'South'), dl = _irYearSlots('daily', 2027, 'South');
    const p203 = mem.find(x => x.id === 203), share = _irFairShares(mem, wk, 'weekend').base[203];
    const out = {
      nov: { weekendTarget: sum(p => irWkndTargetMonth(p, '2027-11')), regularWeekends: wk.filter(d => d.startsWith('2027-11')).length,
        weekdayTarget: sum(p => irDailyTargetMonth(p, '2027-11')), regularWeekdays: dl.filter(d => d.startsWith('2027-11')).length },
      year: { weekendTarget: sum(p => irWkndTargetPeriod(p, months)), regularWeekends: wk.length, weekdayTarget: sum(p => irDailyTargetPeriod(p, months)), regularWeekdays: dl.length },
      p203: { fairShare: Math.round(share * 100) / 100, target: Math.round(irWkndTargetPeriod(p203, months) * 100) / 100 },
    };
    // Rebalance → "Current Distribution" shows that target
    nav('ir-rebalance', document.querySelector('.snav-item[data-pg="ir-rebalance"]')); await wait(30);
    const yr = document.getElementById('irr-yr');
    if (![...yr.options].some(o => o.value === '2027')) { const o = document.createElement('option'); o.value = '2027'; o.textContent = '2027'; yr.appendChild(o); }
    yr.value = '2027'; document.getElementById('irr-period').value = 'H2'; document.getElementById('irr-grp').value = 'South'; document.getElementById('irr-type').value = 'weekend';
    renderIRRebalancePrep(); await wait(20);
    const row = [...document.querySelectorAll('#irr-current tr')].map(tr => [...tr.children].map(td => T(td.textContent))).find(c => /^S203/.test(c[0] || ''));
    out.rebalanceRow = row || null;
    const h2 = months.slice(6);
    out.h2 = { target203: irWkndTargetPeriod(p203, h2).toFixed(1), sum: sum(p => irWkndTargetPeriod(p, h2)), regularWeekends: wk.filter(d => d >= '2027-07').length };
    return out;
  `);
  expect(r.nov.regularWeekends).toBe(3);                                   // 4 Fridays, one starts the Thanksgiving weekend
  expect(r.year.regularWeekends).toBe(46);                                 // 53 Fridays, seven start a holiday weekend
  expect(r.nov.weekdayTarget).toBe(r.nov.regularWeekdays);                 // the weekday target was right already
  expect(r.year.weekdayTarget).toBe(r.year.regularWeekdays);
  // rs-v141: November 4 against 3 regular weekends, the year 53 against 46; 203's target 9.11 against a fair share of 7.89
  expect(r.nov.weekendTarget, 'South weekend targets of November 2027').toBe(r.nov.regularWeekends);
  expect(r.year.weekendTarget, 'South weekend targets of 2027').toBe(r.year.regularWeekends);
  // (month-by-month shares of a group with a mid-year starter differ from the yearly share by a few hundredths)
  expect(Math.abs(r.p203.target - r.p203.fairShare), `203: target ${r.p203.target} vs the builder's fair share ${r.p203.fairShare}`).toBeLessThan(0.15);
  expect(r.rebalanceRow, 'the Rebalance page lists 203').not.toBeNull();
  expect(r.h2.sum, 'H2 (Jul–Dec): the targets the Rebalance page shows add up to the regular weekends').toBe(r.h2.regularWeekends);
  expect(r.rebalanceRow[4], 'S203\'s weekend target on the Rebalance page, H2').toBe(r.h2.target203);
});

test('A1-13: a new block over regular IR call of a pool nobody holds yet — the import confirm and the "bring in line" confirm name those calls; they stay', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    // the live data before the import of 2026-11-30: no "New Year's" 2027 yet; the 2027 call schedule is built
    F.buildLive({ tg: 'thu', tgHolder: 103840, defs: DEFS.filter(d => d.id !== 106415), rows: ROWS.filter(h => h.name !== "New Year's") }, DEFS, ROWS);
    _isRestoring = true;
    S.irCalls.push({ id: 996401, physId: 26389, date: '2027-12-31', callType: 'weekend', irGroup: 'North', site: 'CHN', notes: 'Auto' });
    S.irCalls.push({ id: 996402, physId: 200, date: '2027-12-31', callType: 'weekend', irGroup: 'South', site: 'CHS', notes: 'Auto' });
    S.irCalls.push({ id: 996403, physId: 26391, date: '2027-11-26', callType: 'weekend', irGroup: 'North', site: 'CHE', notes: 'Auto' });   // the weekend Thanksgiving is about to get
    _isRestoring = false; _markDateIdxDirty();
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
    holTab('define', document.querySelectorAll('#hol-tabs .tab')[0]); await wait(20);
    // "Fix now" (bring existing holidays in line), declined: what does the confirm say?
    answer = () => false; asked.length = 0;
    await holAlignQuick(); await wait(30);
    const out = { align: asked[0] || '' };
    // Import official holidays 2027
    answer = () => true; asked.length = 0;
    document.getElementById('holoff-year').value = '2027';
    await importOfficialHolidays(); await wait(60);
    out.importMsg = asked[0] || '';
    out.ny = S.holidayDefs.filter(d => d.name === "New Year's" && d.year === 2027).map(d => d.dates.join(','));
    out.stay = [996401, 996402, 996403].map(id => { const c = S.irCalls.find(x => x.id === id); return c ? c.physId + ':' + c.notes : null; });
    return out;
  `);
  // rs-v141: the confirm did not mention the calls sitting on the new block / the added weekend of a pool nobody holds
  expect(r.align).toMatch(/Thanksgiving 2027: add Sat–Sun Nov 27–28, 2027/);
  expect(r.align).toMatch(/stays until that holiday call is assigned \(it then takes its place\): N26391, T's regular IR North weekend call of Fri Nov 26/);
  expect(r.importMsg).toMatch(/Regular IR call already on this new block — it stays until that holiday call is assigned \(its holder then takes its place\):\n• New Year's: N26389, T's regular IR North weekend call of Fri Dec 31, 2027; S200, T's regular IR South weekend call of Fri Dec 31, 2027/);
  expect(r.importMsg).toMatch(/stays until that holiday call is assigned \(it then takes its place\): N26391, T's regular IR North weekend call of Fri Nov 26/);
  expect(r.ny).toEqual(['2027-12-31,2028-01-01,2028-01-02']);
  expect(r.stay, 'nothing was removed: the calls stay until the holiday is assigned').toEqual(['26389:Auto', '200:Auto', '26391:Auto']);
});

// ── rs-v144 fix stage: the attack on the merged holiday batch (builders and views) ───────────────────────────
// Each of these failed on the merged batch before the fix stage. In-page helpers A2build / A2views / A2preview
// (a synthetic practice shaped like the live one, ids only), passed as source and rebuilt with new Function.

function A2build(o) {
  o = o || {};
  _isRestoring = true;
  S.irGroups = ['North', 'South', 'Western'];
  S.sites = [['CHN', 'North'], ['CHE', 'North'], ['Riverview', 'North'], ['CHS', 'South'], ['STFS', 'South'], ['Fran-Western', 'Western'], ['At Home / Remote', '']]
    .map(([name, irGroup]) => ({ name, irGroup, irAnchors: [], irFillins: [] }));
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
  ];
  S.physicians = roster.map(([id, last, irFte, drFte, irGroup, start, prim, pools]) => Object.assign({
    id, first: 'T', last, role: drFte > 0 ? 'MIXED' : 'IR', drFte, irFte, irGroup, irSitePrim: prim || null,
    drSubs: [], irSubs: [], address: '', shiftElig: { s1: true, wknd: false }, irCallBlackouts: [], siteRules: [], tbRules: [],
    dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [], irCallPools: pools.slice(),
  }, start ? { startDate: start } : {}));
  S.physicians.push({ id: 900, first: 'T', last: 'Dryden', role: 'DR', drFte: 1, irFte: 0, irGroup: null, drSubs: [], irSubs: [], shiftElig: { s1: true, wknd: true } });
  S.physicians.push({ id: 901, first: 'T', last: 'Draper', role: 'DR', drFte: 1, irFte: 0, irGroup: null, drSubs: [], irSubs: [], shiftElig: { s1: true, wknd: true } });
  if (o.phys) o.phys(S.physicians);
  let id = 700;
  const sl = () => ({ drSlots: 1, irSlotsByGroup: Object.assign({ North: 1, South: 1 }, o.slotsExtra || {}) });
  const ny26 = officialUSHolidays(2026).find(h => /New Year/.test(h.name));
  S.holidayDefs = [Object.assign({ id: id++, name: ny26.name, year: 2026, dates: ny26.dates.slice(), notes: 'Official' }, sl())]
    .concat(officialUSHolidays(2027).map(h => Object.assign({ id: id++, name: h.name, year: 2027, dates: h.dates.slice(), notes: 'Official' }, sl())));
  if (o.defs) o.defs(S.holidayDefs);
  S.holidays = []; let hid = 800000;
  const N = [26388, 26389, 26391, 106061, 106062, 26392, 26386], So = [201, 200, 206, 205, 203, 207, 106404];
  if (o.draw !== false) S.holidayDefs.forEach((d, i) => {
    [['IR-North', N[i % N.length]], ['IR-South', So[i % So.length]]].forEach(([g, pid]) => {
      if (o.skip && o.skip(d, g)) return;
      d.dates.forEach(date => S.holidays.push({ id: hid++, name: d.name, year: d.year, date, physId: pid, group: g, notes: 'Auto-lottery (weighted)' }));
    });
  });
  S.vacations = [];
  S.irCalls = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = [];
  S.natLangRules = []; S.tumorBoards = []; S.clinics = []; S.openShifts = [];
  S.irShiftSlots = {}; S.irShiftSlotLabels = {}; S.irSlots = {};
  S.holNeeds = {}; S.wkndNeeds = {};
  S.nextId = 90000;
  S.cfg = Object.assign({}, S.cfg, { irDailyMaxYr: 30, irWkndMaxYr: 7, irDailyMax: 30, irWkndMax: 7, irMax: 30, holidayBlockGap: 3, skipUniversalHolidays: false });
  if (o.ownPool !== undefined) S.cfg.irDailyOwnPool = o.ownPool;
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
  if (typeof _repopulateIRGroupSelects === 'function') _repopulateIRGroupSelects();
  _resyncAllHolidaysCore();
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
}

async function A2views(year) {
  const Y = String(year);
  const months = Array.from({ length: 12 }, (_, i) => `${Y}-${String(i + 1).padStart(2, '0')}`);
  const groups = getIRGroups();
  const r6 = x => (typeof x === 'number' && isFinite(x)) ? Math.round(x * 1e4) / 1e4 : String(x);
  const out = { slots: {}, tgt: {}, unf: {}, wb: {}, hol: {}, pv: null };
  groups.forEach(g => {
    const D = _irYearSlots('daily', Y, g), W = _irYearSlots('weekend', Y, g);
    out.slots[g] = { daily: D, weekend: W };
    const mem = (typeof _callGroupMembers === 'function') ? _callGroupMembers(g, `${Y}-01-01`, `${Y}-12-31`) : S.physicians.filter(p => p.irFte > 0 && p.irGroup === g);
    out.tgt[g] = months.map(ym => [ym, D.filter(d => d.startsWith(ym)).length, r6(mem.reduce((s, p) => s + irDailyTargetMonth(p, ym), 0)),
      W.filter(d => d.startsWith(ym)).length, r6(mem.reduce((s, p) => s + irWkndTargetMonth(p, ym), 0))]);
    out.hol[g] = { pool: _holPoolPhysicians('IR-' + g, year).map(p => p.id), prop: mem.map(p => [p.id, r6(_holPoolFteProp(p, 'IR-' + g, year))]),
      career: _holCareerData('IR-' + g).map(d => [d.p.id, r6(d.actTot), r6(d.fairTot), r6(d.balance)]) };
  });
  out.tgtAll = months.map(ym => [ym, r6(S.physicians.reduce((s, p) => s + irDailyTargetMonth(p, ym), 0)), r6(S.physicians.reduce((s, p) => s + irWkndTargetMonth(p, ym), 0))]);
  if (typeof _irOwnPoolTable === 'function') out.own = _irOwnPoolTable(Y, '');
  const uf = _scanUnfilled({ fromYM: `${Y}-01`, months: 12, cat: 'all' });
  groups.forEach(g => {
    out.unf[g] = { ircall: uf.filter(x => x.cat === 'ircall' && x.group === g).map(x => x.date), irwknd: uf.filter(x => x.cat === 'irwknd' && x.group === g).map(x => x.date),
      holiday: uf.filter(x => x.cat === 'holiday' && x.group === g).map(x => x.date + ' ' + x.detail) };
  });
  // the All Call workbook, captured
  let sheets = null; const p0 = window.prompt, x0 = _xlsxDownload;
  window.prompt = () => Y; _xlsxDownload = (n, s) => { sheets = s; };
  try { exportAllCallWorkbook(Y); } finally { window.prompt = p0; _xlsxDownload = x0; }
  if (sheets) {
    const open = sheets.find(s => s.name === 'Open slots').rows.slice(1);
    groups.forEach(g => { out.wb[g] = { daily: open.filter(r => r[3] === g && r[2] === 'IR call · Weekday').map(r => r[0]), weekend: open.filter(r => r[3] === g && r[2] === 'IR call · Weekend (Fri→Mon)').map(r => r[0]),
      hol: open.filter(r => r[3] === g && /holiday/.test(r[2])).map(r => r[0] + ' ' + r[2]), other: open.filter(r => r[3] === g && !/^IR call · (Weekday|Weekend)/.test(r[2]) && !/holiday/.test(r[2])).map(r => r.join('|')) }; });
    out.wbTot = sheets.find(s => s.name === 'Totals by physician').rows;
  }
  return out;
}

async function A2preview(year, period, typ, grp, ym) {
  nav('ir-auto', document.querySelector('.snav-item[data-pg="ir-auto"]'));
  const yr = document.getElementById('ira-yr');
  if (![...yr.options].some(o => o.value === String(year))) { const o = document.createElement('option'); o.value = String(year); o.textContent = String(year); yr.appendChild(o); }
  yr.value = String(year);
  document.getElementById('ira-period').value = period || 'year'; _iraTogglePeriodInputs();
  if (ym) document.getElementById('ira-mo').value = ym;
  document.getElementById('ira-type').value = typ || 'both';
  const gs = document.getElementById('ira-grp');
  if (grp && grp !== 'both' && ![...gs.options].some(o => o.value === grp)) { const o = document.createElement('option'); o.value = grp; o.textContent = grp; gs.appendChild(o); }
  gs.value = grp || 'both';
  S.iraPreview = [];
  previewIRAA._deferred = true;
  try { previewIRAA(); } finally { previewIRAA._deferred = false; }
  const pv = (S.iraPreview || []).map(a => ({ physId: a.physId, date: a.date, callType: a.callType, irGroup: a.irGroup, cover: !!a._cover }));
  const last = previewIRAA._last || {};
  const lim = {};
  Object.entries(last.lim || {}).forEach(([id, L]) => { lim[id] = { D: L.D ? { max: String(L.D.max), share: L.D.share, base: L.D.base, cap: L.D.cap, pm: String(L.D.pm) } : null, W: L.W ? { max: String(L.W.max), share: L.W.share, base: L.W.base, cap: L.W.cap } : null }; });
  return { pv, lim, pools: last.pools || null, text: document.getElementById('ira-box').textContent.replace(/\s+/g, ' ') };
}


const A2SRC = { build: A2build.toString(), views: A2views.toString(), preview: A2preview.toString() };

async function bootA2(page, tag) {
  await page.clock.setFixedTime(new Date(2026, 11, 4, 12));
  await openApp(page, '/index.html?e2e=' + tag);
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(SRC => {
    window.A2build = new Function('return ' + SRC.build)();
    window.A2views = new Function('return ' + SRC.views)();
    window.A2preview = new Function('return ' + SRC.preview)();
    window.A2fresh = () => {
      if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
      if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
    };
  }, A2SRC);
}

// v144-A2-01 — the IR weekday TARGET (irDailyTargetMonth, rows path _cfteTargetRows too) leaves out only the days
// _irHolidayWeekday calls holiday; it does not leave out a weekday the group's holiday call already HOLDS.
// _irYearSlots, the Call Builder, Unfilled Slots and the All Call workbook do (and irWkndTargetMonth does for
// Fridays). Path: Holiday Call → Define Holidays → Delete "Thanksgiving" 2027 → Cancel ("keep the assignments
// for historical records"). The holders keep their rows, so the load-time mirror keeps their Thanksgiving
// IR calls (Thu Nov 25 daily + the Fri Nov 26 weekend); with the fallback off nothing else calls Nov 25 a
// holiday. Every builder and view counts 17 regular weekday slots in Nov 2027; the FTE Monitor / Rebalance
// "Current Distribution" targets add up to 18, so every member looks 1/7 of a call short.
test('v144-A2-01: IR weekday call targets leave out a weekday the group\'s holiday call holds — the FTE Monitor targets add up to the weekdays the Call Builder, Unfilled Slots and the All Call workbook count (definition deleted, its assignments kept)', async ({ page }) => {
  test.setTimeout(120_000);
  await bootA2(page, 'v144-a2-01');
  const r = await page.evaluate(async () => {
    A2build({ ownPool: false });
    const tg = S.holidayDefs.find(d => d.name === 'Thanksgiving' && d.year === 2027);
    const c0 = window.confirm; window.confirm = () => false;      // Cancel = keep the assignments
    try { deleteHolDef(tg.id); } finally { window.confirm = c0; }
    _resyncAllHolidaysCore(); A2fresh();                          // as at the next load
    const held = S.irCalls.filter(c => c.irGroup === 'North' && c.date === '2027-11-25' && _isHolidaySyncedCall(c)).length;
    const v = await A2views(2027);
    const nov = v.tgt.North[10];                                  // [ym, daily slots, Σ daily targets, wknd slots, Σ wknd targets]
    const pv = await A2preview(2027, 'month', 'both', '', '2027-11');
    return { held, nov, unf: v.unf.North.ircall.filter(d => d.startsWith('2027-11')).length,
      wb: v.wb.North.daily.filter(d => d.startsWith('2027-11')).length,
      built: pv.pv.filter(a => a.irGroup === 'North' && a.callType === 'daily').length };
  });
  expect(r.held).toBe(1);                       // the kept assignment's holiday call holds Thu Nov 25
  expect(r.nov[1]).toBe(17);                    // _irYearSlots: 17 regular weekday slots
  expect(r.unf).toBe(17);                       // Unfilled Slots agrees
  expect(r.wb).toBe(17);                        // the All Call workbook agrees
  expect(r.built).toBe(17);                     // the Call Builder fills 17
  expect(r.nov[4]).toBeCloseTo(r.nov[3], 6);    // the weekend targets agree with the weekend slots
  expect(r.nov[2]).toBeCloseTo(r.nov[1], 6);    // was 18 (Σ irDailyTargetMonth) before the fix
});

// v144-A2-02 — All Call workbook → Open slots: an IR holiday WEEKEND with no holiday call is left off the sheet as
// soon as ANY weekend call of the group sits on its Friday. The week grid now offers "Assign a regular weekend
// call anyway…" on an open holiday weekend and says "A regular call put here does not count as the holiday";
// the Holiday tab / Unfilled Slots still list the holiday as open, the workbook's `!hw.has(c.date)` test
// (hw = every weekend call of the group, regular included) drops the row.
test('v144-A2-02: the All Call workbook keeps an open IR holiday weekend on the Open slots sheet after a regular call is put on its Friday', async ({ page }) => {
  test.setTimeout(120_000);
  await bootA2(page, 'v144-a2-02');
  const r = await page.evaluate(async () => {
    A2build({ ownPool: false, skip: (d, g) => d.name === 'Thanksgiving' && d.year === 2027 && g === 'IR-North' });
    const wbRows = async () => (await A2views(2027)).wb.North.hol;
    const before = await wbRows();
    // the week grid: Mon Nov 22, 2027, North → "Assign a regular weekend call anyway…" (confirm: OK)
    document.getElementById('irb-week').value = '2027-11-22';
    const gs = document.getElementById('irb-grp');
    if (![...gs.options].some(o => o.value === 'North')) { const o = document.createElement('option'); o.value = 'North'; gs.appendChild(o); }
    gs.value = 'North';
    renderIRWeekBuilder();
    const offered = !!document.querySelector('#irb-week-content button[onclick*="addIRWeekend(\'North\',\'2027-11-26\')"]');
    document.getElementById('irwk-phys-North').value = '26389';
    const c0 = window.confirm, a0 = window.alert; window.confirm = () => true; window.alert = () => {};
    try { addIRWeekend('North', '2027-11-26'); } finally { window.confirm = c0; window.alert = a0; }
    A2fresh();
    const regular = S.irCalls.filter(c => c.irGroup === 'North' && c.callType === 'weekend' && c.date === '2027-11-26' && !_isHolidaySyncedCall(c)).length;
    const after = await wbRows();
    const unf = _scanUnfilled({ fromYM: '2027-11', months: 1, cat: 'all' }).filter(x => x.cat === 'holiday' && x.group === 'North').map(x => x.date + ' ' + x.detail);
    return { before, after, offered, regular, unf };
  });
  expect(r.before).toContain('2027-11-26 IR holiday weekend');   // open before
  expect(r.offered).toBe(true);
  expect(r.regular).toBe(1);                                      // the regular call is on the Friday
  expect(r.unf.join('\n')).toMatch(/Nov 27\u201328, 2027 \u2014 nobody holds it/);   // Unfilled Slots still lists the weekend as open
  expect(r.after).toContain('2027-11-26 IR holiday weekend');     // it dropped off the sheet before the fix
});

// v144-A2-03 — Holiday Call → Counter, "All groups" + "All Years (Career)": a physician who takes IR call ONLY through
// call-FTE rows (IR FTE 0) and holds an IR holiday shows Balance 0.0 / "Fair share: 0.0", while the
// "IR-North" view shows their real balance. The rs-v144 counter reads _holCareerData(g), whose pool counts
// them (rows-aware), but the "All" physician filter is still `p.drFte > 0 || p.irFte > 0`, so fairByPhys has
// no entry for them and `fairByPhys[+id]?.bal || 0` prints 0. (The filter is older; the batch's comment says
// this tab now shows the SAME figures as Career Balance.)
test('v144-A2-03: Holiday Counter, All groups + Career — a call-FTE-only holder (IR FTE 0) shows the same balance as in their IR group\'s view', async ({ page }) => {
  test.setTimeout(120_000);
  await bootA2(page, 'v144-a2-03');
  const r = await page.evaluate(async () => {
    A2build({ ownPool: false, phys: P => P.push({ id: 990, first: 'T', last: 'Zeller', role: 'IR', drFte: 0, irFte: 0, irGroup: 'North', irSitePrim: null,
      drSubs: [], irSubs: [], shiftElig: { s1: true, wknd: false }, irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [],
      siteSeqRules: [], allowedSites: [], irCallPools: [], irCallFte: [{ group: 'North', fte: 0.5, from: '2027-01-01', to: '' }] }) });
    S.holidays.forEach(h => { if (h.name === 'Labor Day' && h.year === 2027 && h.group === 'IR-North') h.physId = 990; });
    _resyncAllHolidaysCore(); A2fresh();
    const read = grp => {
      const g = document.getElementById('hcg'), y = document.getElementById('hcy');
      if (![...g.options].some(o => o.value === grp)) { const o = document.createElement('option'); o.value = grp; g.appendChild(o); }
      g.value = grp; renderHolCounter(); y.value = 'all'; renderHolCounter();
      const tr = [...document.querySelectorAll('#hol-counter tbody tr')].find(t => /Zeller/.test(t.cells[0].textContent));
      const td = tr && tr.querySelector('td[title^="Fair share"]');
      return td ? { bal: td.textContent.trim(), fair: td.title } : null;
    };
    const career = _holCareerData('IR-North').find(d => d.p.id === 990);
    return { all: read('ALL'), north: read('IR-North'), career: career ? { bal: career.balance, fair: career.fairTot } : null };
  });
  expect(r.career).not.toBeNull();               // the career data counts them in IR-North
  expect(r.north.bal).toBe((r.career.bal > 0 ? '+' : '') + r.career.bal.toFixed(1));
  expect(r.all).not.toBeNull();                  // they are listed in the All view (they hold a holiday)
  expect(r.all.bal).toBe(r.north.bal);           // All showed 0.0 (Fair share: 0.0) before the fix
});
