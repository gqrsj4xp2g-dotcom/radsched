// Physician Schedules (rs-v151): one physician's schedule on screen (calendar, list, totals) and in Excel.
// The same duties feed all of them, so every test compares them with each other and with the app's counters.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const XLSX = require('../../vendor/xlsx.full.min.js');
const { openApp, launchSyntheticUser } = require('./helpers');

const IR = 1, MIX = 2, DR = 3, TWIN = 4, NEW = 5;

async function start(page, role = 'superuser', physId = null) {
  await page.clock.setFixedTime(new Date(2026, 9, 15, 9, 0));      // Thu Oct 15, 2026, local time
  await openApp(page, '/index.html?e2e=phys-schedule');
  await launchSyntheticUser(page, role);
  await page.evaluate(({ physId }) => {
    const mk = (id, first, last, role, x = {}) => ({ id, first, last, degree: 'MD', role, drFte: role === 'IR' ? 0 : 1, irFte: role === 'DR' ? 0 : 1, irGroup: role === 'DR' ? null : 'South', drSubs: [], irSubs: [],
      shiftElig: { s1: true, s2: true, s3: true, home: true, wknd: true }, irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [], ...x });
    _isRestoring = true;
    S.irGroups = ['South', 'North'];
    S.physicians = [mk(1, 'Ann', "O'Alpha", 'IR'), mk(2, 'Bob', 'Beta', 'MIXED'), mk(3, 'Cy', 'Gamma', 'DR'), mk(4, 'Cy', 'Gamma', 'DR'), mk(5, 'José/Dee', '=Núñez', 'IR', { irGroup: 'North', startDate: '2027-03-15' })];
    S.irCalls = [
      { id: 101, physId: 1, date: '2026-10-06', callType: 'daily', irGroup: 'South', site: '', notes: 'Auto' },
      { id: 102, physId: 1, date: '2026-10-30', callType: 'weekend', irGroup: 'South', site: 'CHS', notes: 'Auto' },      // Fri Oct 30 → Mon Nov 2
      { id: 103, physId: 1, date: '2027-12-31', callType: 'weekend', irGroup: 'South', site: '', notes: '' },             // Fri Dec 31 → Mon Jan 3, 2028
      { id: 104, physId: 1, date: '2026-10-13', callType: 'daily', irGroup: 'North', site: '', notes: '' },               // covering North
      { id: 105, physId: 1, date: '2026-11-26', callType: 'daily', irGroup: 'South', site: '', notes: 'Thanksgiving (Holiday)' },
      { id: 106, physId: 1, date: '2026-11-27', callType: 'weekend', irGroup: 'South', site: '', notes: 'Thanksgiving (Holiday)' },
      { id: 107, physId: 1, date: '2027-01-01', callType: 'weekend', irGroup: 'South', site: '', notes: "New Year's Day (Holiday)" },
      { id: 108, physId: 2, date: '2026-10-07', callType: 'daily', irGroup: 'South', site: '', notes: 'Auto' },
      { id: 109, physId: 5, date: '2027-03-19', callType: 'weekend', irGroup: 'North', site: '', notes: '' },
    ];
    S.holidays = [
      { id: 301, physId: 1, date: '2026-11-26', name: 'Thanksgiving', year: 2026, group: 'IR-South' },
      { id: 302, physId: 1, date: '2026-11-28', name: 'Thanksgiving', year: 2026, group: 'IR-South' },
      { id: 303, physId: 1, date: '2026-11-29', name: 'Thanksgiving', year: 2026, group: 'IR-South' },
      { id: 304, physId: 1, date: '2027-01-01', name: "New Year's Day", year: 2026, group: 'IR-South' },
      { id: 305, physId: 3, date: '2026-12-25', name: 'Christmas', year: 2026, group: 'DR', wshift: 'day', sub: 'Neuro' },
      { id: 306, physId: 3, date: '2026-12-26', name: 'Christmas', year: 2026, group: 'DR', wshift: 'day', sub: 'Neuro' },
      { id: 307, physId: 3, date: '2026-12-27', name: 'Christmas', year: 2026, group: 'DR', wshift: 'day', sub: 'Neuro' },
    ];
    S.weekendCalls = [
      { id: 201, physId: 3, satDate: '2026-10-31', sunDate: '2026-11-01', wshift: 'swing', sub: 'Body' },                 // month edge
      { id: 202, physId: 3, date: '2026-10-17', wshift: 'day', sub: '' },                                                 // an old row: one date only
    ];
    S.drShifts = [
      { id: 401, physId: 3, date: '2026-10-05', shift: '1st', site: 'Main', sub: 'Neuro', notes: 'Auto' },
      { id: 402, physId: 3, date: '2026-10-06', shift: '2nd', site: 'Main', sub: 'Neuro', notes: '=HYPERLINK("http://x","y")' },
      { id: 403, physId: 3, date: '2026-10-07', shift: 'Home', site: 'Home', sub: '', notes: '', autoHome: true },        // automatic fill: not listed
      { id: 404, physId: 3, date: '2026-10-08', shift: 'Home', site: 'Home', sub: '', notes: '' },                        // a real home shift
      { id: 405, physId: 3, date: '2026-10-21', shift: 'Home', site: 'Home', sub: '', notes: 'Vacation Sold Back' },
      { id: 406, physId: 3, date: '2026-10-22', shift: 'Home', site: 'Home', sub: '', notes: 'Vacation Sold Back' },
      { id: 407, physId: 2, date: '2026-10-07', shift: '1st', site: 'Main', sub: 'Body', notes: '' },
    ];
    S.irShifts = [{ id: 501, physId: 1, date: '2026-10-07', shift: '1st', site: 'CHS', irGroup: 'South', notes: '' }, { id: 502, physId: 2, date: '2026-10-09', shift: '1st', site: 'CHS', irGroup: 'South', notes: '' }];
    S.vacations = [
      { id: 601, physId: 3, start: '2026-10-19', end: '2026-10-23', type: 'Vacation', notes: 'family <b>trip</b>' },
      { id: 602, physId: 3, start: '2026-10-21', end: '2026-10-22', type: 'Vacation Sold Back', notes: '' },              // works these two
      { id: 603, physId: 3, start: '2026-10-12', end: '2026-10-13', type: 'whatif', notes: '' },                          // a Tools scenario
      { id: 604, physId: 1, start: '2026-10-20', end: '2026-10-20', type: 'CME', notes: '' },
      { id: 605, physId: 1, start: '2026-10-20', end: '2026-10-20', type: 'CME', notes: '' },                             // entered twice
    ];
    S.tumorBoards = [{ id: 701, name: 'GI board', active: true, dayOfWeek: 3, time: '07:00', durationMin: 60, allowedPhysIds: [2], sites: ['Main'], subs: [], recurrence: { type: 'weekly', dayOfWeek: 3 } }];
    S.clinics = []; S.openShifts = [];
    _isRestoring = false; _markDateIdxDirty();
    if (physId != null) CU = { ...CU, physId };
    window.__toasts = []; const t = _toast; _toast = (m, k) => { window.__toasts.push(m); return t(m, k); };
    window.alert = m => window.__toasts.push(m);
  }, { physId });
}
const open = (page, physId, set = {}) => page.evaluate(({ physId, set }) => { openPhysSchedule(physId); _psSet(set); }, { physId, set });
// What the page shows: totals, calendar (date → chips), list rows.
const screen = page => page.evaluate(() => {
  const txt = e => e.textContent.replace(/\s+/g, ' ').trim(), st = _psState(), q = s => [...document.querySelectorAll('#ps-body ' + s)], was = st.view;
  const tot = Object.fromEntries(q('[data-pstot]').map(e => [e.dataset.pstot, [+txt(e.querySelector('.met-val')), txt(e.querySelector('.met-sub'))]]));
  st.view = 'cal'; renderPhysSched();
  const cal = Object.fromEntries(q('[data-psday]').map(e => [e.dataset.psday, [...e.querySelectorAll('.ev')].map(x => [...x.querySelectorAll('.ps-l,.ps-x')].map(txt).join(' – '))]).filter(e => e[1].length));
  st.view = 'list'; renderPhysSched();
  const list = q('.ps-row').map(r => [...r.children].map(txt));
  st.view = was; renderPhysSched();
  return { tot, cal, list };
});
async function download(page, click) {
  const [dl] = await Promise.all([page.waitForEvent('download'), click()]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rs-xlsx-')), dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file, ...book(fs.readFileSync(file)) };
}
function book(buf) {
  const wb = XLSX.read(buf, { cellStyles: true, cellNF: true });
  return { wb, grid: n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true }) };
}
const serial = iso => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 864e5);
const press = (page, sel) => download(page, () => page.locator(sel).click());
const excel = page => press(page, '#ps-dl');
// The same file without the browser's download step (which Chromium slows down after a dozen in a row)
const excelBytes = async page => book(Buffer.from(await page.evaluate(async () => {
  const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click; let got = null;
  URL.createObjectURL = b => { got = b; return 'blob:none'; }; HTMLAnchorElement.prototype.click = () => {};
  try { document.getElementById('ps-dl').click(); } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
  return [...new Uint8Array(await got.arrayBuffer())];
})));
const body = x => x.grid('Schedule').slice(5);
// Excel's Calendar sheet as date → duties, read back from the month blocks
function excelCal(x) {
  const out = {}, M = 'January February March April May June July August September October November December'.split(' ');
  let ym = '';
  x.grid('Calendar').slice(4).forEach(row => {
    const m = /^(\w+) (\d{4})$/.exec(row[0]);
    if (m && M.includes(m[1])) { ym = `${m[2]}-${String(M.indexOf(m[1]) + 1).padStart(2, '0')}`; return; }
    row.forEach((c, dow) => { const l = String(c).split('\n'); if (l.length < 2) return; const d = `${ym}-${l[0].padStart(2, '0')}`; expect(new Date(d + 'T00:00:00Z').getUTCDay()).toBe(dow); out[d] = l.slice(1); });
  });
  return out;
}

test('a weekend call runs Fri to Mon across the end of a month and of a year, and is counted once, where it starts', async ({ page }) => {
  await start(page);
  await open(page, IR);
  let s = await screen(page);                                       // the current month by default: October 2026
  await expect(page.locator('#ps-body .ps-per')).toHaveText('October 2026');
  expect(s.cal['2026-10-30']).toEqual(['IR weekend call – South']);
  expect(s.cal['2026-10-31']).toEqual(['IR weekend call – South']);
  expect(s.cal['2026-11-01']).toBeUndefined();
  expect(s.list.find(r => /IR weekend call/.test(r[2])).slice(0, 2)).toEqual(['Oct 30, 2026 – Nov 2, 2026', 'Fri–Mon']);
  expect(s.tot.irWk[0]).toBe(1);
  await open(page, IR, { ym: '2026-11' });
  s = await screen(page);
  expect(s.cal['2026-11-01']).toEqual(['IR weekend call – South']);
  expect(s.cal['2026-11-02']).toEqual(['IR weekend call – South']);
  expect(s.tot.irWk).toEqual([0, '+1 counted in October 2026']);
  expect(s.list[0][5]).toBe('Counted in October 2026');
  for (const [ym, n] of [['2027-12', 1], ['2028-01', 0]]) {
    await open(page, IR, { ym });
    s = await screen(page);
    expect(s.tot.irWk[0]).toBe(n);
    expect(s.list.find(r => /IR weekend/.test(r[2]))[0]).toBe('Dec 31, 2027 – Jan 3, 2028');
    expect(Object.keys(s.cal)).toEqual(n ? ['2027-12-31'] : ['2028-01-01', '2028-01-02', '2028-01-03']);
  }
});

test('DR weekend call, home shifts, sold-back vacation and automatic home days read as the physician works them', async ({ page }) => {
  await start(page);
  await open(page, DR);
  const s = await screen(page);
  expect(s.cal['2026-10-17']).toEqual(['DR weekend call – Day']);
  expect(s.cal['2026-10-18']).toEqual(['DR weekend call – Day']);
  expect(s.cal['2026-10-31']).toEqual(['DR weekend call – Swing']);
  expect(s.cal['2026-10-07']).toBeUndefined();                       // automatic home fill
  expect(s.cal['2026-10-08']).toEqual(['Home shift']);
  expect(s.cal['2026-10-12']).toBeUndefined();                       // a what-if row
  expect([19, 20, 21, 22, 23].map(d => s.cal[`2026-10-${d}`][0])).toEqual(['Vacation', 'Vacation', 'Home shift', 'Home shift', 'Vacation']);
  expect(s.tot.dr).toEqual([2, '+3 home shifts']);
  expect(s.tot.drWk).toEqual([2, '1 swing']);
  expect(s.tot.off).toEqual([3, '3 weekdays · 2 weekdays sold back']);
  expect(s.tot.irWk).toBeUndefined();                                // a DR physician has no IR tiles
  expect(s.list.filter(r => /Time off/.test(r[2])).map(r => r[0])).toEqual(['Oct 19, 2026 – Oct 20, 2026', 'Oct 23, 2026']);
  expect(s.list.find(r => /Time off/.test(r[2]))[5]).toBe('family <b>trip</b>');   // shown as text
  await expect(page.locator('#ps-body')).toContainText('1 automatic home day is not listed');
});

test('a holiday call and the IR calls it is mirrored into read as one duty; a holiday counts where the app counts it', async ({ page }) => {
  await start(page);
  await open(page, IR, { ym: '2026-11' });
  let s = await screen(page);
  for (const d of [26, 27, 28, 29, 30]) expect(s.cal[`2026-11-${d}`]).toEqual(['Holiday call – Thanksgiving']);
  expect(s.list.filter(r => /holiday/i.test(r[2])).length).toBe(1);
  expect(s.list.find(r => /holiday/i.test(r[2])).slice(0, 2)).toEqual(['Nov 26, 2026 – Nov 30, 2026', 'Thu–Mon']);
  expect([s.tot.hol[0], s.tot.irDay[0], s.tot.irWk[0]]).toEqual([1, 0, 0]);
  await open(page, IR, { ym: '2027-01' });                          // New Year's of 2026, on its real dates
  s = await screen(page);
  expect(s.cal['2027-01-01']).toEqual(["Holiday call – New Year's Day"]);
  expect(s.tot.hol).toEqual([0, '+1 counted in December 2026']);
  await open(page, IR, { ym: '2026-12' });                          // … which is where its count is, with nothing to draw there
  s = await screen(page);
  expect([s.tot.hol, s.list, s.cal]).toEqual([[1, '1 worked in January 2027'], [], {}]);
  await open(page, DR, { ym: '2026-12' });
  s = await screen(page);
  expect(s.list).toEqual([['Dec 25, 2026 – Dec 27, 2026', 'Fri–Sun', 'DR holiday call Christmas · Day', '', 'Neuro', '']]);
  expect(s.tot.hol[0]).toBe(1);
});

test('call for another IR group says so; a start date is shown and an empty month says why', async ({ page }) => {
  await start(page);
  await open(page, IR);
  let s = await screen(page);
  expect(s.cal['2026-10-13']).toEqual(['IR call – North (covering)']);
  expect(s.list.find(r => /^Oct 13/.test(r[0]))[5]).toBe('covering North (South)');
  expect(s.tot.irDay).toEqual([2, '1 covering another group']);
  expect(s.tot.off[0]).toBe(1);                                     // the same CME day entered twice is one
  expect(s.list.filter(r => /Time off/.test(r[2])).length).toBe(1);
  await open(page, NEW, { ym: '2026-10' });
  await expect(page.locator('.ps-who')).toContainText('Start date Mar 15, 2027');
  await expect(page.locator('.ps-none')).toHaveText('No assignments or time off for =Núñez, José/Dee in October 2026. Their start date is Mar 15, 2027.');
  await page.locator('#ps-dl').click();
  expect(await page.evaluate(() => window.__toasts.at(-1))).toMatch(/^Nothing to download/);
  await open(page, MIX);
  s = await screen(page);
  expect(s.cal['2026-10-07']).toEqual(['1st shift – Main', 'IR call – South', 'GI board – 07:00–08:00']);
  expect(s.tot.meet[0]).toBe(4);
  await page.evaluate(() => { _isRestoring = true; S.tumorBoards[0].allowedPhysIds = [5]; _isRestoring = false; });
  await open(page, NEW, { ym: '2027-03' });                          // a participant from the start date (Mon Mar 15) on
  expect((await screen(page)).list.filter(r => /Tumor board/.test(r[2])).map(r => r[0])).toEqual(['Mar 17, 2027', 'Mar 24, 2027', 'Mar 31, 2027']);
});

test('on a phone the calendar keeps its seven columns, nothing runs off the side, and names and notes are shown as text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await page.evaluate(() => { _isRestoring = true; const x = '<img src=x onerror="window.__xss=1">'; Object.assign(S.physicians[2], { last: x, degree: x }); S.physicians[0].irGroup = x; S.irGroups.push(x);
    Object.assign(S.drShifts[0], { site: x, sub: x, notes: x }); S.vacations[0].type = x; S.holidays[4].name = x; S.holidays[4].date = '2026-10-28'; S.tumorBoards[0].name = x; S.tumorBoards[0].allowedPhysIds = [3]; _isRestoring = false; _markDateIdxDirty(); });
  for (const set of [{ view: 'cal' }, { view: 'list' }, { mode: 'year', view: 'cal' }, { view: 'list' }]) {
    await open(page, DR, set);
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelectorAll('#page-phys-sched img').length, window.__xss || 0])).toEqual([0, 0, 0]);
  }
  await open(page, DR, { mode: 'month', view: 'cal' });
  expect(await page.evaluate(() => { const x = d => Math.round(document.querySelector(`[data-psday="2026-10-${d}"]`).getBoundingClientRect().left); return [x('01') === x('08'), x('04') === x('11'), x('01') > x('04')]; })).toEqual([true, true, true]);   // Oct 1 is a Thursday
});

// Another schedule than start()'s: every collection that is not given is emptied.
const put = (page, data) => page.evaluate(data => {
  _isRestoring = true;
  ['drShifts', 'irShifts', 'irCalls', 'weekendCalls', 'holidays', 'vacations', 'tumorBoards', 'clinics', 'openShifts', 'holidayDefs'].forEach(k => { S[k] = data[k] || []; });
  _isRestoring = false; _markDateIdxDirty();
}, data);

test('a part of a weekend claimed from Open Shifts is on its own day, with its hours, and is counted once', async ({ page }) => {
  await start(page);
  // the rows rs_claim_open_shift writes for a one-day claim of a weekend call, and for some hours of a DR shift and an IR call
  const wk = (id, sat, sun, covDay, x) => ({ id, physId: DR, satDate: sat, sunDate: sun, sub: 'Neuro', site: '', ctype: 'Primary', wshift: 'day', covDay, covFrom: null, covTo: null, notes: 'Claimed (part)', ...x });
  await put(page, { weekendCalls: [wk(10, '2026-10-24', '2026-10-25', '2026-10-24'), wk(11, '2026-10-31', '2026-11-01', '2026-11-01', { covFrom: '08:00', covTo: '12:00' })],
    drShifts: [{ id: 12, physId: DR, date: '2026-10-20', shift: '1st', site: 'Main', sub: '', covFrom: '07:00', covTo: '11:00', notes: 'Claimed 07:00–11:00', autoHome: false }],
    irCalls: [{ id: 13, physId: IR, date: '2026-10-20', callType: 'daily', irGroup: 'South', site: '', covFrom: '17:00', covTo: '23:00', notes: 'Claimed 17:00–23:00' }] });
  expect(await page.evaluate(() => _transferAssignmentLabel({ kind: 'wk', ...S.weekendCalls[0] }))).toContain('2026-10-24 ·');   // the app's own reading: one day
  await open(page, DR);
  let s = await screen(page);
  expect(s.cal).toEqual({ '2026-10-20': ['1st shift – Main · 07:00–11:00'], '2026-10-24': ['DR weekend call – Day'] });
  expect(s.list.map(r => r.slice(0, 3))).toEqual([['Oct 20, 2026', 'Tue', 'DR shift 1st · 07:00–11:00'], ['Oct 24, 2026', 'Sat', 'DR weekend call Day']]);
  expect(excelCal(await excelBytes(page))).toEqual(s.cal);
  expect(s.tot.drWk).toEqual([2, '1 worked in November 2026']);      // the Tally files a weekend under its Saturday
  await open(page, DR, { ym: '2026-11' });
  s = await screen(page);
  expect(s.cal).toEqual({ '2026-11-01': ['DR weekend call – Day · 08:00–12:00'] });
  expect(s.tot.drWk).toEqual([0, '+1 counted in October 2026']);
  await open(page, IR, { ym: '2026-10' });
  expect((await screen(page)).cal).toEqual({ '2026-10-20': ['IR call – South · 17:00–23:00'] });
  // a range that has days of that month itself: the day, not the month
  await open(page, DR, { mode: 'range', from: '2026-11-01', to: '2026-11-05' });
  expect((await screen(page)).tot.drWk[1]).toBe('+1 counted in October 2026');
  await put(page, { irCalls: [{ id: 14, physId: IR, date: '2026-10-30', callType: 'weekend', irGroup: 'South', site: '', notes: '' }] });
  await open(page, IR, { from: '2026-10-31', to: '2026-11-05' });
  expect((await screen(page)).tot.irWk).toEqual([0, '+1 counted on Oct 30, 2026, before this period']);
});

test('holiday call: each DR day says the shift held that day; one IR slot under two names is one duty; two holders are pointed out', async ({ page }) => {
  await start(page);
  const h = (id, physId, name, d, x = { group: 'IR-South' }) => ({ id, physId, name, year: 2026, date: d, notes: '', ...x }), dr = (wshift, sub) => ({ group: 'DR', wshift, sub });
  const call = physId => ({ id: 9, physId, date: '2026-12-25', callType: 'weekend', irGroup: 'South', site: '', notes: 'Christmas Day (Holiday)' });
  await put(page, { holidays: [h(1, DR, 'Christmas Day', '2026-12-25', dr('day', 'Neuro')), h(2, DR, 'Christmas Day', '2026-12-27', dr('day', 'Neuro')), h(3, DR, 'Christmas Day', '2026-12-26', dr('swing', 'Body')),
    h(4, IR, 'Christmas', '2026-12-25'), h(5, IR, 'Christmas Day', '2026-12-25'), h(6, IR, 'Christmas Day', '2026-12-26')], irCalls: [call(IR)] });
  await open(page, DR, { ym: '2026-12' });
  let s = await screen(page);
  expect(s.cal).toEqual({ '2026-12-25': ['Holiday call – Christmas Day (Day)'], '2026-12-26': ['Holiday call – Christmas Day (Swing)'], '2026-12-27': ['Holiday call – Christmas Day (Day)'] });
  expect(s.list.map(r => [r[0], r[2], r[4], r[5]])).toEqual([['Dec 25, 2026', 'Day', 'Neuro', 1], ['Dec 26, 2026', 'Swing', 'Body', 2], ['Dec 27, 2026', 'Day', 'Neuro', 3]]
    .map(([d, t, sub, i]) => [d, `DR holiday call Christmas Day · ${t}`, sub, `Part ${i} of 3 of one holiday call: Fri–Sun Dec 25–27, 2026`]));
  expect(excelCal(await excelBytes(page))).toEqual(s.cal);
  expect(s.tot.hol[0]).toBe(1);
  await open(page, IR);
  s = await screen(page);
  expect(Object.values(s.cal)).toEqual(Array(4).fill(['Holiday call – Christmas / Christmas Day']));       // Fri → Mon
  expect(s.list.map(r => [r[0], r[5]])).toEqual([['Dec 25, 2026 – Dec 28, 2026', '']]);
  expect(s.tot.hol).toEqual([2, '1 call under two names, counted twice']);                                 // as the Tally and the Counter
  expect(await page.evaluate(() => _tallyCompute('2026-12-01', '2026-12-31')[1].hol)).toBe(2);
  // IR South's Christmas with two holders: the one who is not on the IR calendar must not read it as settled
  await put(page, { holidays: [h(1, IR, 'Christmas', '2026-12-25'), h(2, IR, 'Christmas', '2026-12-26'), h(3, MIX, 'Christmas Day', '2026-12-25'), h(4, MIX, 'Christmas Day', '2026-12-26')], irCalls: [call(MIX)] });
  for (const id of [IR, MIX]) {
    await open(page, id);
    s = await screen(page);
    expect(s.list[0][5]).toBe('⚠ 2 physicians hold the weekend call of Fri Dec 25, 2026 (Fri→Mon): the IR calendar shows Beta, Bob');
    expect(s.cal['2026-12-25'][0]).toMatch(/⚠ 2 holders$/);
  }
});

test('time off: picked weeks in a row are one vacation, with the same end in every month, and a sold-back day is never blank', async ({ page }) => {
  await start(page);
  await put(page, {});
  await page.evaluate(() => { _isRestoring = true; S.vacPicking.year = 2027; _doAssignVacWeek(3, 1, 10); _doAssignVacWeek(3, 2, 11); _isRestoring = false; });   // each Saturday to the Sunday after: they share a weekend
  await open(page, DR, { mode: 'year', ym: '2027-03' });
  let s = await screen(page);
  expect(s.list.length).toBe(1);
  expect([Object.keys(s.cal).length, s.tot.off[0], ...new Set(Object.values(s.cal).map(String))]).toEqual([16, 16, 'Vacation']);
  const v = (id, start, end, type) => ({ id, physId: DR, start, end, type, notes: '' });
  await put(page, { vacations: [v(1, '2026-10-26', '2026-11-06', 'Vacation'), v(2, '2026-11-02', '2026-11-06', 'Vacation Sold Back'), v(3, '2026-11-04', '2026-11-04', 'Sick')],
    drShifts: [{ id: 5, physId: DR, date: '2026-11-03', shift: 'Home', site: 'At Home / Remote', sub: '', notes: 'Auto home-fill', autoHome: true }] });   // its DR home shifts were cleared, or an automatic one was there first
  for (const set of [{ mode: 'year', ym: '2026-10' }, { mode: 'month' }, { mode: 'month', ym: '2026-11' }]) {
    await open(page, DR, set);
    s = await screen(page);
    expect(s.list.filter(r => /Vacation$/.test(r[2])).map(r => r[0])).toEqual(['Oct 26, 2026 – Nov 1, 2026']);
  }
  expect([2, 3, 4, 5, 6, 7].map(d => s.cal[`2026-11-0${d}`]?.join())).toEqual(['Sold back – working day', 'Home shift', 'Sick', 'Sold back – working day', 'Sold back – working day', undefined]);
  expect(s.list.find(r => /^Nov 3/.test(r[0]))[5]).toBe('Vacation sold back');
  expect([s.tot.dr, s.tot.off]).toEqual([[0, '+1 home shift'], [2, '1 weekday · 5 weekdays sold back']]);
  expect(excelCal(await excelBytes(page))).toEqual(s.cal);
});

test('Notes: what a person typed, not the marks of the app\'s own tools, nor why a colleague is away', async ({ page }) => {
  await start(page);
  expect(await page.evaluate(() => ['Auto', 'Quick assign', 'Auto home-fill', 'Auto (with call)', 'Auto-paired with IR call (holiday-sync)', 'Auto: IR unscheduled', 'Auto: cross-group IR fill (South→North)', 'Auto (covering North)', 'Auto-lottery (balanced)',
    'MCF (cross-group)', 'VP|2026|42|Wk42', 'Imported: pick SMITH - 1', 'Imported: Smith (2)', 'Auto (on-call)', 'Auto (cross-group fill-in)', 'Auto-fill (Home→Proc)', 'Rebalanced', 'Rebalanced (on-call)', 'Reassigned by hand', 'Reassigned by hand (on-call)'].map(_psNote).join(''))).toBe('');
  expect(await page.evaluate(() => ['VP|2026|42|Wk42 family trip', 'Auto; call me first', 'Imported: pick Smith; back Friday', 'Auto accident recovery', 'Claimed (Sat only)', 'Auto (sick cover for Ellis, Kendall)', 'Reassigned by hand · Stone clinic', 'Rebalanced budget talk'].map(_psNote)))
    .toEqual(['family trip', 'call me first', 'back Friday', 'Auto accident recovery', 'Claimed (Sat only)', 'cover for Ellis, Kendall', 'Stone clinic', 'Rebalanced budget talk']);
});

test('calendar, list, totals and Excel say the same thing, and the totals are the app\'s own counts', async ({ page }) => {
  await start(page);
  for (const set of [{ mode: 'month', ym: '2026-10' }, { mode: 'year', ym: '2026-10' }, { mode: 'year', ym: '2027-10' }, { mode: 'range', from: '2026-10-07', to: '2026-11-28' }]) {
    for (const id of [IR, MIX, DR, NEW]) {
      await open(page, id, set);
      const s = await screen(page);
      const app = await page.evaluate(id => { const per = _psPeriod(_psState()), t = _tallyCompute(per.from, per.to)[id] || {}, y = per.from.slice(0, 4);
        const auto = S.drShifts.filter(x => x.physId === id && x.autoHome && x.date >= per.from && x.date <= per.to).length, n = k => t[k] || 0;
        return { t: [n('dr1') + n('dr2') + n('dr3'), n('drHome') - auto, n('wkDay') + n('wkSwing'), n('ir'), n('ircD'), n('ircW'), n('hol')], yr: [_wkndYearCount(id, y), _irCallYearCount(id, 'daily', y), _irCallYearCount(id, 'weekend', y)] }; }, id);
      if (!s.list.length) continue;
      const x = await excelBytes(page), tot = x.grid('Totals').slice(5).map(r => r[1]);
      expect(tot.slice(0, 7)).toEqual(app.t);
      if (set.mode === 'year') expect([tot[2], tot[4], tot[5]]).toEqual(app.yr);
      const keys = ['dr', 'drHome', 'drWk', 'irShift', 'irDay', 'irWk', 'hol', 'off', 'meet'];
      Object.entries(s.tot).forEach(([k, v]) => expect(tot[keys.indexOf(k)]).toBe(v[0]));
      expect(excelCal(x)).toEqual(s.cal);
      const rows = body(x);
      expect(rows.map(r => [r[2], `${r[3]} ${r[4]}`.trim(), r[5], r[6], r[7]].map(v => v.replace(/\s+/g, ' ')))).toEqual(s.list.map(r => r.slice(1)));
      expect(rows.map(r => r[0])).toEqual(rows.map(r => r[0]).slice().sort((a, b) => a - b));
      // the list covers exactly the days that have something in the calendar
      const days = new Set(); rows.forEach(r => { for (let d = r[0]; d <= r[1]; d++) days.add(d); });
      const per = await page.evaluate(() => _psPeriod(_psState()));
      expect([...days].filter(d => d >= serial(per.from) && d <= serial(per.to)).sort()).toEqual(Object.keys(s.cal).map(serial).sort());
    }
  }
});

test('the Excel file: heading, real dates, frozen header, widths, print setup, and text that can never be a formula', async ({ page }) => {
  await start(page);
  await open(page, DR);
  const x = await excel(page);
  expect(x.name).toBe('Schedule_Gamma_Cy_2026-10.xlsx');
  expect(x.wb.SheetNames).toEqual(['Schedule', 'Calendar', 'Totals']);
  const head = x.grid('Schedule').slice(0, 5);
  expect(head[0][0]).toBe('Schedule: Gamma, Cy MD');
  expect(head[1][0]).toBe('October 2026  ·  DR  ·  DR FTE 1');
  expect(head[2][0]).toBe('Downloaded Oct 15, 2026');
  expect(head[4]).toEqual(['From', 'To', 'Day(s)', 'Assignment', 'Shift / type', 'Site', 'Group / subspecialty', 'Notes']);
  expect(body(x)[0].slice(0, 7)).toEqual([serial('2026-10-05'), serial('2026-10-05'), 'Mon', 'DR shift', '1st', 'Main', 'Neuro']);
  // a second reader, which knows nothing of the app: openpyxl (skipped where it is not installed)
  let py = true;
  try { execFileSync('python3', ['-c', 'import openpyxl'], { stdio: 'ignore' }); } catch (_) { py = false; }
  if (py) {
    const out = JSON.parse(execFileSync('python3', ['-c', `
import openpyxl, json, sys
wb = openpyxl.load_workbook(sys.argv[1]); s = wb['Schedule']; c = wb['Calendar']
print(json.dumps({'a6': s['A6'].value.isoformat(), 'fmt': s['A6'].number_format, 'isdate': s['A6'].is_date, 'freeze': [w.freeze_panes for w in wb], 'orient': [w.page_setup.orientation for w in wb],
  'titles': [w.print_title_rows for w in wb], 'filter': s.auto_filter.ref, 'h7': s['H7'].value, 'h7t': s['H7'].data_type, 'h7q': bool(s['H7'].quotePrefix), 'width': [s.column_dimensions['H'].width, c.column_dimensions['A'].width],
  'wrap': c['B7'].alignment.wrap_text, 'cal': c['B7'].value, 'formulas': sum(1 for w in wb for r in w.iter_rows() for q in r if q.data_type == 'f')}))`, x.file]).toString());
    expect(out).toEqual({ a6: '2026-10-05T00:00:00', fmt: 'mmm\\ d\\,\\ yyyy', isdate: true, freeze: ['A6', 'A5', 'A6'], orient: ['landscape', 'landscape', 'landscape'], titles: ['$5:$5', '$4:$4', '$5:$5'],
      filter: `A5:H${5 + body(x).length}`, h7: '=HYPERLINK("http://x","y")', h7t: 's', h7q: true, width: [44, 18], wrap: true, cal: '5\n1st shift – Main', formulas: 0 });
  }
});

test('every other Excel download is written byte for byte as before', async ({ page }) => {
  await start(page);
  const sha = await page.evaluate(async () => {
    const got = [], make = URL.createObjectURL; URL.createObjectURL = b => { got.push(b); return make.call(URL, b); };
    _xlsxDownload('Pin', [{ name: 'One', rows: [['A', 'B', ''], ['=1+1', 2, null], ["é & <x> \"q\" '", -3.5, '\u000b']] }, { name: 'Two & more', rows: [['H']] }]);
    URL.createObjectURL = make;
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await got[0].arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('');
  });
  expect(sha).toBe('dda21da4b5dc1349bf7e27dd09e94bdd603ea14e7cb8609f274d8bcc25e0454e');      // the rs-v150 writer's file for these rows
});

test('Download all: a summary, then one sheet per physician under the filter, with valid and different names', async ({ page }) => {
  await start(page);
  await open(page, IR, { mode: 'year', ym: '2026-10', show: 'all' });
  await expect(page.locator('#ps-dl-all')).toHaveText('⬇ Download all 5 (Excel)');
  const x = await press(page, '#ps-dl-all');
  expect(x.name).toBe('Schedules_All_physicians_2026.xlsx');
  expect(x.wb.SheetNames).toEqual(['Summary', '=Núñez, José Dee', 'Beta, Bob', 'Gamma, Cy (DR)', 'Gamma, Cy (DR) 2', "O'Alpha, Ann"]);
  const sum = x.grid('Summary');
  expect(sum[1][0]).toBe('2026  ·  All physicians (5)');
  expect(sum[4]).toEqual(['Physician', 'Role', 'DR FTE', 'IR FTE', 'IR group', 'Start date', 'DR shifts', 'DR home shifts', 'DR weekend call', 'IR procedure shifts', 'IR weekday call', 'IR weekend call', 'Holiday call', 'Days off']);
  expect(sum.slice(5).map(r => r.slice(0, 2).concat(r.slice(6)))).toEqual([
    ['=Núñez, José/Dee', 'IR', 0, 0, 0, 0, 0, 0, 0, 0], ['Beta, Bob', 'Mixed DR + IR', 1, 0, 0, 1, 1, 0, 0, 0], ['Gamma, Cy (DR)', 'DR', 2, 3, 2, 0, 0, 0, 1, 3],
    ['Gamma, Cy (DR) 2', 'DR', 0, 0, 0, 0, 0, 0, 0, 0], ["O'Alpha, Ann", 'IR', 0, 0, 0, 1, 2, 1, 2, 1]]);
  expect(sum[5][5]).toBe(serial('2027-03-15'));
  expect(x.wb.Sheets.Summary.A10.l.location || x.wb.Sheets.Summary.A10.l.Target).toContain("'O''Alpha, Ann'!A1");
  expect(x.grid('=Núñez, José Dee')[5][0]).toBe('No assignments or time off in this period.');
  // the same rows as the physician's own file
  await open(page, IR);
  expect(x.grid("O'Alpha, Ann").slice(5)).toEqual(body(await excel(page)));
  // the IR group filter
  await open(page, NEW, { show: 'g:North', ym: '2027-10' });
  const y = await press(page, '#ps-dl-all');
  expect(y.name).toBe('Schedules_IR_group_North_2027.xlsx');
  expect(y.wb.SheetNames).toEqual(['Summary', '=Núñez, José Dee']);
});

test('a physician downloads only their own schedule; the page and everyone else\'s files are refused in the functions', async ({ page }) => {
  await start(page, 'user', DR);
  const files = [];
  page.on('download', d => files.push(d.suggestedFilename()));
  const r = await page.evaluate(async () => {
    const per = _psPeriodOf('year', '2026-10'), seen = [..._psCollect([1, 2, 3], per.from, per.to).keys()];
    openPhysSchedule(1); const opened = document.querySelector('.page.on')?.id;
    exportPhysSchedule(1, per); await exportPhysScheduleAll();
    _psState().physId = 1; psDownload();
    nav('phys-sched', null); renderPhysSched();
    return { seen, opened, body: document.getElementById('ps-body').innerHTML, options: document.getElementById('ps-phys').options.length, toasts: window.__toasts.length,
      menu: getComputedStyle(document.querySelector('.snav-item[data-pg="phys-sched"]')).display };
  });
  expect(r).toEqual({ seen: [DR], opened: r.opened, body: '', options: 0, toasts: r.toasts, menu: 'none' });
  expect(r.opened).not.toBe('page-phys-sched');
  expect(r.toasts).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#page-phys-sched')).toBeHidden();
  await page.waitForTimeout(300);
  expect(files).toEqual([]);
  await page.evaluate(() => nav('my-schedule', document.querySelector('.snav-item[data-pg="my-schedule"]')));
  const m = await download(page, () => page.getByRole('button', { name: 'Download Excel: month shown' }).click());
  expect(m.name).toBe('Schedule_Gamma_Cy_2026-10.xlsx');
  expect(m.grid('Schedule')[0][0]).toBe('Schedule: Gamma, Cy MD');
  expect(body(m).length).toBe(9);
  const y = await download(page, () => page.getByRole('button', { name: 'Download Excel: whole year' }).evaluate(e => e.click()));
  expect(y.name).toBe('Schedule_Gamma_Cy_2026.xlsx');
  await page.evaluate(() => { CU = { ...CU, physId: null }; exportMySchedule('month'); });
  expect(await page.evaluate(() => window.__toasts.at(-1))).toMatch(/not linked to a physician/);
  expect(files.length).toBe(2);
});

test('My Schedule with the month typed as text (Safari on a Mac): the file is the month shown, or none', async ({ page }) => {
  await start(page, 'user', DR);
  const got = await page.evaluate(() => {
    nav('my-schedule', null);
    const got = [], e = document.getElementById('my-mo'); e.type = 'text'; _xlsxSave = f => got.push(f);
    S.drShifts.push({ id: 490, physId: 3, date: '2027-03-02', shift: '1st', site: 'Main', sub: '', notes: '' });
    for (const v of ['2027-3', 'March 2027', '2027-13']) { e.value = v; exportMySchedule('month'); exportMySchedule('year'); }
    return got;
  });
  expect(got).toEqual(['Schedule_Gamma_Cy_2027-03', 'Schedule_Gamma_Cy_2027']);
  expect(await page.evaluate(() => window.__toasts.at(-1))).toMatch(/^Enter the month/);
});

test('the picker: a click lists everyone, names match in any order, arrows go on from the current one, and a changed roster never picks another person', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { _isRestoring = true; 'Ellis Foster Grant Ingram Jensen Kline Lockwood'.split(' ').forEach((last, i) => S.physicians.push({ ...JSON.parse(JSON.stringify(S.physicians[2])), id: 20 + i, last, first: 'Rowan' })); _isRestoring = false; });
  await open(page, 21);
  const input = page.getByRole('textbox', { name: 'Physician' }), opts = page.locator('.ps-pick [role=option]'), on = page.locator('.ps-pick [role=option].on'), name = page.locator('.ps-name');
  await input.click();
  await expect(opts).toHaveCount(12);
  await expect(on).toContainText('Foster');
  await input.fill('rowan ell');
  await expect(opts).toHaveText(['Ellis, Rowan']);
  await input.press('Enter');
  await expect(name).toHaveText('Ellis, Rowan MD');
  await input.press('ArrowDown');                                    // open again, one further than Ellis
  await expect(opts).toHaveCount(12);
  await input.press('Enter');
  await expect(name).not.toHaveText('Ellis, Rowan MD');
  await input.fill('jensen');
  const remote = change => page.evaluate(async src => {              // a save of someone else arrives
    await window.__rsMockSupabase.__flushFixtureEdits();
    if (!window.__rsMockSupabase.__rows.find(r => r.id === _ROW_ID)) await _pushToSupabase();
    const d = JSON.parse(window.__rsMockSupabase.__rows.find(r => r.id === _ROW_ID).data);
    (0, eval)(src)(d);
    window.__rsMockSupabase.__deliverRevision(d); _refreshCurrentPage();
  }, `(${change})`);
  await remote(d => { d.physicians.push({ ...d.physicians[0], id: 77, last: 'Aaron', first: 'New' }); });
  await input.press('Enter');
  await expect(name).toHaveText('Jensen, Rowan MD');
  // the physician on screen is removed by someone else: the page says whose schedule it shows now
  await remote(d => { d.physicians = d.physicians.filter(p => p.last !== 'Jensen'); });
  await expect(page.locator('#ps-body [role=status]')).toHaveText(/^Jensen, Rowan is no longer on the physician list\. This is /);
  await expect(input).not.toHaveValue(/Jensen/);
  await page.evaluate(() => _refreshCurrentPage());
  await expect(page.locator('#ps-body [role=status]')).toBeVisible();        // until the viewer does something
  await page.locator('#ps-show').selectOption('DR');
  await expect(page.locator('#ps-body [role=status]')).toHaveCount(0);
});

test('the "Downloaded" message leaves the buttons free; in dark mode the page prints in dark text, and alone', async ({ page }) => {
  await start(page);
  await page.evaluate(() => document.body.setAttribute('data-theme', 'dark'));
  await open(page, DR, { view: 'list' });
  await excel(page);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => ['ps-dl', 'ps-dl-all'].map(id => { const b = document.getElementById(id), r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.right - 4, r.top + r.height / 2)); }))).toEqual([true, true]);
  await page.emulateMedia({ media: 'print' });
  expect(await page.evaluate(() => ['.ps-name', '.met-val', '.ps-row td'].filter(s => getComputedStyle(document.querySelector('#page-phys-sched ' + s)).color.match(/\d+/g).slice(0, 3).reduce((n, x) => n + +x, 0) > 450))).toEqual([]);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.page')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id));
  expect(await shown()).toEqual(['page-phys-sched']);
  await page.evaluate(() => nav('physicians', null));
  expect(await shown()).not.toContain('page-phys-sched');
});

test('looking and downloading save nothing; the choice is remembered; edits and updates from others redraw the page', async ({ page }) => {
  await start(page);
  const state = () => page.evaluate(() => ({ saves: window.__rsMockSupabase.__saveLog.length, asked: window.__asked, dirty: _hasUnsavedChanges, data: JSON.stringify(['physicians', 'drShifts', 'irShifts', 'irCalls', 'weekendCalls', 'holidays', 'vacations', 'tumorBoards'].map(k => S[k])) }));
  await page.evaluate(() => { _isRestoring = true; for (let i = 11; i < 16; i++) S.physicians.push({ ...JSON.parse(JSON.stringify(S.physicians[2])), id: i, last: 'Zed' + i }); _isRestoring = false; });   // 8 or more: the type-to-filter picker
  await page.evaluate(async () => { await _pushToSupabase(); clearTimeout(_saveTimeout) /* the app start's own save */; window.__asked = 0; const t = triggerSave; triggerSave = (...a) => { window.__asked++; return t(...a); }; });
  const before = await state();
  await page.evaluate(() => nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')));
  await page.locator('#page-physicians button', { hasText: 'Schedule' }).nth(1).click();
  await expect(page.locator('#page-phys-sched')).toBeVisible();
  // type a name in the picker, then step
  const pick = page.locator('.ps-pick input');
  await pick.click(); await pick.fill('gamma'); await pick.press('ArrowDown'); await pick.press('Enter');
  expect(await page.evaluate(() => _psState().physId)).toBe(TWIN);
  await page.locator('#ps-prev').click();
  await expect(page.locator('.ps-name')).toHaveText('Gamma, Cy MD');
  await expect(pick).toHaveValue('Gamma, Cy (DR)');
  expect(await page.evaluate(() => _psState().physId)).toBe(DR);
  await excel(page);
  await press(page, '#ps-dl-all');
  await page.locator('#ps-mode').selectOption('year');
  await expect(page.locator('#ps-body .cal-grid')).toHaveCount(12);
  await page.locator('[data-psview="list"]').click();
  await page.locator('#ps-when button[title="Later"]').click();
  await expect(page.locator('#ps-body .ps-per')).toHaveText('2027');
  await page.locator('#ps-when button', { hasText: 'Today' }).click();
  expect(await state()).toEqual(before);
  const st = await page.evaluate(() => { _psMem = null; const s = _psState(); return [s.physId, s.mode, s.ym, s.view]; });   // as after a reload
  expect(st).toEqual([DR, 'year', '2026-10', 'list']);
  // a range that makes no sense is explained, not drawn
  await page.locator('#ps-mode').selectOption('range');
  await page.locator('#ps-from').fill('2026-12-31'); await page.locator('#ps-from').dispatchEvent('change');
  await page.locator('#ps-to').fill('2026-10-01'); await page.locator('#ps-to').dispatchEvent('change');
  await expect(page.locator('#ps-body')).toHaveText('The From date is after the To date.');
  await expect(page.locator('#ps-dl')).toBeDisabled();
  await page.locator('#ps-mode').selectOption('month');
  const n = await page.locator('.ps-row').count();
  await page.evaluate(() => { const d = JSON.parse(window.__rsMockSupabase.__rows.find(r => r.id === _ROW_ID).data); d.drShifts.push({ id: 499, physId: 3, date: '2026-10-09', shift: '3rd', site: 'Main', sub: 'Body', notes: '' }); window.__rsMockSupabase.__deliverRevision(d); _refreshCurrentPage(); });   // as the poll and realtime do
  await expect(page.locator('.ps-row')).toHaveCount(n + 1);
  await page.evaluate(() => { S.drShifts = S.drShifts.filter(s => s.id !== 499); _afterMutation(); });
  await expect(page.locator('.ps-row')).toHaveCount(n);
});

test('99 physicians and 18,000 DR shifts: a year draws at once and Download all does not freeze the page', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    _isRestoring = true;
    const base = JSON.parse(JSON.stringify(S.physicians[0]));
    S.physicians = Array.from({ length: 99 }, (_, i) => ({ ...base, id: i + 1, last: 'Name' + String(i).padStart(2, '0'), first: 'Test', role: ['DR', 'IR', 'MIXED'][i % 3] }));
    const days = Array.from({ length: 365 }, (_, i) => addDays('2027-01-01', i));
    S.drShifts = Array.from({ length: 18000 }, (_, i) => ({ id: 1e4 + i, physId: i % 99 + 1, date: days[Math.floor(i / 99) * 2 % 365], shift: ['1st', '2nd', '3rd', 'Home'][i % 4], site: 'Main Hospital', sub: 'Neuro', notes: 'Auto' }));
    S.vacations = Array.from({ length: 1847 }, (_, i) => ({ id: 5e4 + i, physId: i % 99 + 1, start: days[i * 7 % 360], end: days[i * 7 % 360 + 4], type: 'Vacation', notes: '' }));
    S.irCalls = Array.from({ length: 365 }, (_, i) => ({ id: 7e4 + i, physId: i % 33 * 3 + 2, date: days[i], callType: parseDateLocal(days[i]).getDay() === 5 ? 'weekend' : 'daily', irGroup: 'South', site: '', notes: '' }));
    _isRestoring = false; _markDateIdxDirty();
  });
  await open(page, 3, { mode: 'year', ym: '2027-01', show: 'all' });
  const draw = await page.evaluate(() => { const t = performance.now(); renderPhysSched(); return performance.now() - t; });
  await page.evaluate(() => { window.__gap = 0; let t = performance.now(); window.__beat = setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - t); t = n; }, 5); });
  const t0 = Date.now(), x = await press(page, '#ps-dl-all');
  const gap = await page.evaluate(() => window.__gap), kb = Math.round(fs.statSync(x.file).size / 1024);
  console.log(`year drawn in ${Math.round(draw)} ms; 99 schedules in ${Date.now() - t0} ms (longest pause ${Math.round(gap)} ms), ${kb} KB`);
  expect(x.wb.SheetNames.length).toBe(100);
  expect(x.grid('Summary').slice(5).reduce((n, r) => n + r[6] + r[7], 0)).toBe(18000);
  expect(draw).toBeLessThan(500);
  expect(gap).toBeLessThan(1500);
});
