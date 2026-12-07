// Holiday call: the call holidays and their weekend; New Year's is one holiday of the year that is ending (rs-v140).
//
// The owner's rule. The holidays that carry holiday call are Memorial Day, Independence Day, Labor Day,
// Thanksgiving, Christmas Day and New Year's. Each goes with its ASSOCIATED WEEKEND — the closest one, the
// weekend with the fewest days between it and the holiday (a Wednesday holiday goes with the weekend after) —
// even when it falls on a weekday. The block is the holiday itself (plus its federal observed day) and that
// Saturday and Sunday; the days in between are regular days. New Year's Eve and the New Year's Day after it are
// ONE holiday that belongs to the year that is ending: New Year's 2027 is Dec 31, 2027 + Jan 1, 2028, and the
// Dec 31, 2026 + Jan 1, 2027 one is 2026's.
//
// Through rs-v139 a Thursday Thanksgiving was Thursday only (its weekend was handed out as regular call), the
// official import created all 11 federal holidays, and a New Year's block was filed under its JANUARY year, so
// Auto-Assign for 2027 drew the New Year's of Jan 1, 2027. Every test here fails on rs-v139.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { openApp, launchSyntheticUser } = require('./helpers');

// The live practice's holiday data on 2026-11-30 (real ids, no names): definitions, IR holiday assignments and
// the IR calls around them. Read from the extract when it is there; the copy below is the same data.
const EMBEDDED = {
  holidayDefs: [
    {"id":97895,"name":"Christmas Day","year":2026,"dates":["2026-12-25","2026-12-26","2026-12-27"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":97890,"name":"Independence Day","year":2026,"dates":["2026-07-03","2026-07-04","2026-07-05"],"notes":"Official (falls 2026-07-04, observed 2026-07-03)","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":97891,"name":"Labor Day","year":2026,"dates":["2026-09-05","2026-09-06","2026-09-07"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":97888,"name":"Memorial Day","year":2026,"dates":["2026-05-23","2026-05-24","2026-05-25"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":97885,"name":"New Year's Day","year":2026,"dates":["2026-01-01"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":98634,"name":"New Year's Eve","year":2026,"dates":["2026-12-31"],"notes":"Practice holiday","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":97894,"name":"Thanksgiving","year":2026,"dates":["2026-11-26"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":100337,"name":"Christmas Day","year":2027,"dates":["2027-12-24","2027-12-25","2027-12-26"],"notes":"Official (falls 2027-12-25, observed 2027-12-24)","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":100332,"name":"Independence Day","year":2027,"dates":["2027-07-03","2027-07-04","2027-07-05"],"notes":"Official (falls 2027-07-04, observed 2027-07-05)","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":100333,"name":"Labor Day","year":2027,"dates":["2027-09-04","2027-09-05","2027-09-06"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":100330,"name":"Memorial Day","year":2027,"dates":["2027-05-29","2027-05-30","2027-05-31"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":100327,"name":"New Year's Day","year":2027,"dates":["2027-01-01","2027-01-02","2027-01-03"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}},
    {"id":100338,"name":"NY","year":2027,"dates":["2026-12-31"],"notes":"","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1,"Riverview":1}},
    {"id":100336,"name":"Thanksgiving","year":2027,"dates":["2027-11-25"],"notes":"Official","drSlots":1,"irNorthSlots":1,"irSouthSlots":1,"irSlotsByGroup":{"North":1,"South":1}}
  ],
  holidaysIR: [
    {"id":100396,"year":2026,"name":"Thanksgiving","date":"2026-11-26","physId":26388,"group":"IR-North","notes":"Auto-lottery (weighted)"},
    {"id":100325,"year":2026,"name":"Thanksgiving","date":"2026-11-26","physId":203,"group":"IR-South","notes":"Imported history — long weekend th-m"},
    {"id":17887,"year":2026,"name":"Christmas","date":"2026-12-24","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":100399,"year":2026,"name":"Christmas Day","date":"2026-12-25","physId":206,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":17888,"year":2026,"name":"Christmas","date":"2026-12-25","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":17889,"year":2026,"name":"Christmas","date":"2026-12-26","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":100400,"year":2026,"name":"Christmas Day","date":"2026-12-26","physId":206,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":100401,"year":2026,"name":"Christmas Day","date":"2026-12-27","physId":206,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":17890,"year":2026,"name":"Christmas","date":"2026-12-27","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":100393,"year":2026,"name":"New Year's Eve","date":"2026-12-31","physId":26392,"group":"IR-North","notes":"Auto-lottery (weighted)"},
    {"id":100405,"year":2026,"name":"New Year's Eve","date":"2026-12-31","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106055,"year":2027,"name":"NY","date":"2026-12-31","physId":203,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106051,"year":2027,"name":"New Year's Day","date":"2027-01-01","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106052,"year":2027,"name":"New Year's Day","date":"2027-01-02","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106053,"year":2027,"name":"New Year's Day","date":"2027-01-03","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106047,"year":2027,"name":"Memorial Day","date":"2027-05-29","physId":200,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106048,"year":2027,"name":"Memorial Day","date":"2027-05-30","physId":200,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106049,"year":2027,"name":"Memorial Day","date":"2027-05-31","physId":200,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106039,"year":2027,"name":"Independence Day","date":"2027-07-03","physId":206,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106040,"year":2027,"name":"Independence Day","date":"2027-07-04","physId":206,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106041,"year":2027,"name":"Independence Day","date":"2027-07-05","physId":206,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106043,"year":2027,"name":"Labor Day","date":"2027-09-04","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106044,"year":2027,"name":"Labor Day","date":"2027-09-05","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106045,"year":2027,"name":"Labor Day","date":"2027-09-06","physId":205,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106058,"year":2027,"name":"Thanksgiving","date":"2027-11-25","physId":103840,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106035,"year":2027,"name":"Christmas Day","date":"2027-12-24","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106036,"year":2027,"name":"Christmas Day","date":"2027-12-25","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"},
    {"id":106037,"year":2027,"name":"Christmas Day","date":"2027-12-26","physId":201,"group":"IR-South","notes":"Auto-lottery (weighted)"}
  ],
  irCallsSample: [
    {"id":106056,"date":"2026-12-31","physId":203,"irGroup":"South","callType":"daily","site":"","notes":"NY (Holiday)"},
    {"id":106054,"date":"2027-01-01","physId":201,"irGroup":"South","callType":"weekend","site":"","notes":"New Year's Day (Holiday)"},
    {"id":106315,"date":"2027-01-04","physId":200,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106374,"date":"2027-11-18","physId":200,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106079,"date":"2027-11-19","physId":201,"irGroup":"South","callType":"weekend","site":"","notes":"Auto"},
    {"id":106207,"date":"2027-11-22","physId":205,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106208,"date":"2027-11-23","physId":200,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106115,"date":"2027-11-24","physId":205,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106059,"date":"2027-11-25","physId":103840,"irGroup":"South","callType":"daily","site":"","notes":"Thanksgiving (Holiday)"},
    {"id":106103,"date":"2027-11-26","physId":205,"irGroup":"South","callType":"weekend","site":"","notes":"Auto"},
    {"id":106209,"date":"2027-11-29","physId":203,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106210,"date":"2027-11-30","physId":103840,"irGroup":"South","callType":"daily","site":"","notes":"Auto"},
    {"id":106212,"date":"2027-12-01","physId":205,"irGroup":"South","callType":"daily","site":"","notes":"Auto"}
  ],
};
function liveFixture() {
  for (const f of [process.env.HOL_FIXTURE, path.join(__dirname, 'prod-holidays.json'),
    '/private/tmp/claude-501/-Users-michaelboulous-Desktop-RadApp/71529e36-f1a4-44fd-9be2-55c4228d6d7a/scratchpad/dbg/hol/prod-holidays.json']) {
    try { if (f && fs.existsSync(f)) { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (d && d.holidayDefs && d.holidaysIR) return d; } } catch (_) {}
  }
  return EMBEDDED;
}

// ── the rule, written out independently of the app ──
const D = s => new Date(s + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const add = (s, n) => iso(new Date(D(s).getTime() + n * 864e5));
const dow = s => D(s).getUTCDay();
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// A single-day holiday by weekday (the owner's table).
function blockOf(day) {
  switch (dow(day)) {
    case 6: return [add(day, -1), day, add(day, 1)];    // Sat: observed Friday + its own weekend
    case 0: return [add(day, -1), day, add(day, 1)];    // Sun: its own weekend + observed Monday
    case 1: return [add(day, -2), add(day, -1), day];   // Mon: the weekend before
    case 2: return [add(day, -3), add(day, -2), day];   // Tue: the weekend before (Monday is a gap day)
    case 3: return [day, add(day, 3), add(day, 4)];     // Wed: the weekend after (Thu, Fri are gap days)
    case 4: return [day, add(day, 2), add(day, 3)];     // Thu: the weekend after (Fri is a gap day)
    default: return [day, add(day, 1), add(day, 2)];    // Fri: the weekend after
  }
}
const nthDow = (y, m, wd, n) => { let d = `${y}-${String(m).padStart(2, '0')}-01`; while (dow(d) !== wd) d = add(d, 1); return add(d, (n - 1) * 7); };
const lastDow = (y, m, wd) => { let d = add(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1); while (dow(d) !== wd) d = add(d, -1); return d; };
const actualOf = {
  'Memorial Day': y => lastDow(y, 5, 1), 'Independence Day': y => `${y}-07-04`, 'Labor Day': y => nthDow(y, 9, 1, 1),
  'Thanksgiving': y => nthDow(y, 11, 4, 4), 'Christmas Day': y => `${y}-12-25`,
};
// New Year's by YEAR (the year that is ending), as the owner listed it.
const NEW_YEARS = {
  2026: ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'],
  2027: ['2027-12-31', '2028-01-01', '2028-01-02'],
  2028: ['2028-12-30', '2028-12-31', '2029-01-01'],
  2029: ['2029-12-29', '2029-12-30', '2029-12-31', '2030-01-01'],
  2030: ['2030-12-31', '2031-01-01', '2031-01-04', '2031-01-05'],   // its closest weekend, Dec 28–29, is Christmas's (a Wednesday) → the next closest
  2031: ['2031-12-31', '2032-01-01', '2032-01-03', '2032-01-04'],   // Fri Jan 2 is a gap day
  2032: ['2032-12-31', '2033-01-01', '2033-01-02'],
  2033: ['2033-12-31', '2034-01-01', '2034-01-02'],
  2034: ['2034-12-30', '2034-12-31', '2035-01-01'],
};
// Blocks the owner spelled out.
const SPELLED = {
  'Thanksgiving 2026': ['2026-11-26', '2026-11-28', '2026-11-29'], 'Thanksgiving 2027': ['2027-11-25', '2027-11-27', '2027-11-28'],
  'Christmas Day 2026': ['2026-12-25', '2026-12-26', '2026-12-27'], 'Christmas Day 2027': ['2027-12-24', '2027-12-25', '2027-12-26'],
  'Christmas Day 2028': ['2028-12-23', '2028-12-24', '2028-12-25'], 'Christmas Day 2029': ['2029-12-22', '2029-12-23', '2029-12-25'],
  'Christmas Day 2030': ['2030-12-25', '2030-12-28', '2030-12-29'],
  'Independence Day 2026': ['2026-07-03', '2026-07-04', '2026-07-05'], 'Independence Day 2027': ['2027-07-03', '2027-07-04', '2027-07-05'],
  'Independence Day 2028': ['2028-07-01', '2028-07-02', '2028-07-04'], 'Independence Day 2029': ['2029-07-04', '2029-07-07', '2029-07-08'],
  'Independence Day 2030': ['2030-07-04', '2030-07-06', '2030-07-07'], 'Independence Day 2031': ['2031-07-04', '2031-07-05', '2031-07-06'],
};

// Runs in the page: a clean synthetic practice.  ir: [[id, last, group, fte, extra?]]  dr: [[id, last]]
function buildPractice(opts) {
  _isRestoring = true;
  const base = { first: 'T', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [] };
  S.irGroups = opts.groups || ['North', 'South'];
  S.physicians = (opts.ir || []).map(([id, last, irGroup, irFte, extra]) => Object.assign({}, base, { id, last, role: 'IR', drFte: 0, irFte, irGroup, shiftElig: { s1: true, wknd: false } }, extra || {}))
    .concat((opts.dr || []).map(([id, last]) => Object.assign({}, base, { id, last, role: 'DR', drFte: 1, irFte: 0, shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } })));
  S.irCalls = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.holidays = []; S.holidayDefs = []; S.natLangRules = [];
  S.tumorBoards = []; S.clinics = []; S.openShifts = []; S.holNeeds = {}; S.wkndNeeds = {};
  S.cfg = Object.assign({}, S.cfg, { holidayBlockGap: 3, irDailyMaxYr: 0, irWkndMaxYr: 0, irDailyMax: 0, irMax: 0, irWkndMax: 0 });
  S.nextId = Math.max(S.nextId || 0, 200000);
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
}
const BUILD = buildPractice.toString();

test.beforeEach(async ({ page }, info) => {
  // "Today" is the day the owner asked (2026-11-30) unless a test names another day: "dated today or later"
  // and the default Year must not depend on when the suite runs. Timers keep running.
  const m = /@today=(\d{4})-(\d{2})-(\d{2})/.exec(info.title);
  await page.clock.setFixedTime(m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : new Date(2026, 10, 30, 12));
  await openApp(page, '/index.html?e2e=holiday-weekends');
  await launchSyntheticUser(page, 'superuser');
});

test('the rule: six call holidays a year, each with its closest weekend; New Year\'s is Dec 31 + the Jan 1 after it, under the year that is ending (2026–2034)', async ({ page }) => {
  const got = await page.evaluate(() => {
    const out = {};
    for (let y = 2026; y <= 2034; y++) out[y] = officialUSHolidays(y).map(h => ({ name: h.name, dates: h.dates.slice(), actual: h.actual, days: (h.days || []).slice() }));
    return out;
  });
  const seenDow = new Set();
  for (let y = 2026; y <= 2034; y++) {
    expect(got[y].map(h => h.name), `the call holidays of ${y}`).toEqual(['Memorial Day', 'Independence Day', 'Labor Day', 'Thanksgiving', 'Christmas Day', "New Year's"]);
    for (const h of got[y].slice(0, 5)) {
      const day = actualOf[h.name](y); seenDow.add(dow(day));
      expect(h.actual, `${h.name} ${y}`).toBe(day);
      expect(h.dates, `${h.name} ${y} (${DOW[dow(day)]} ${day})`).toEqual(blockOf(day).sort());
      // the block is the holiday (+ observed day) and one Saturday + Sunday: never a gap day
      expect(h.dates.filter(d => dow(d) === 6).length, `${h.name} ${y}: one Saturday`).toBe(1);
      expect(h.dates.filter(d => dow(d) === 0).length, `${h.name} ${y}: one Sunday`).toBe(1);
      expect(h.dates.length).toBe(3);
    }
    const ny = got[y][5];
    expect(ny.dates, `New Year's of ${y}`).toEqual(NEW_YEARS[y]);
    expect(ny.days, `New Year's of ${y}: its own days`).toEqual([`${y}-12-31`, `${y + 1}-01-01`]);
    expect(ny.dates, `${y} does not hold the New Year's of Jan 1, ${y}`).not.toContain(`${y}-01-01`);
  }
  expect([...seenDow].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);                       // every weekday case came up
  for (const [k, dates] of Object.entries(SPELLED)) {
    const m = /^(.*) (\d{4})$/.exec(k);
    expect(got[m[2]].find(h => h.name === m[1]).dates, k).toEqual(dates);
  }
  expect(blockOf('2030-12-25')).toEqual(['2030-12-25', '2030-12-28', '2030-12-29']);   // Wednesday → the weekend AFTER
});

test('Import official holidays creates only the six, files New Year\'s under the ending year, and skips a holiday whose days are already held', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ ir: [[1, 'A', 'South', 1], [2, 'B', 'North', 1]] });
    const msgs = []; window.confirm = m => { msgs.push(String(m)); return true; }; window.alert = () => {};
    const slots = { drSlots: 1, irSlotsByGroup: { North: 1, South: 1 } };
    _isRestoring = true;
    // this season's New Year's as the live practice holds it: three definitions, two Years, three names
    S.holidayDefs = [
      Object.assign({ id: 11, name: "New Year's Eve", year: 2026, dates: ['2026-12-31'] }, slots),
      Object.assign({ id: 12, name: 'NY', year: 2027, dates: ['2026-12-31'] }, slots),
      Object.assign({ id: 13, name: "New Year's Day", year: 2027, dates: ['2027-01-01', '2027-01-02', '2027-01-03'] }, slots),
      Object.assign({ id: 14, name: 'Turkey Day', year: 2027, dates: ['2027-11-25'] }, slots),            // Thanksgiving 2027 under another name
    ];
    _isRestoring = false;
    // rs-v141: the import also brings the existing holidays in line (one backup first), so it is awaited
    const imp = async y => { document.getElementById('holoff-year').value = String(y); const n0 = S.holidayDefs.length; await importOfficialHolidays(); return S.holidayDefs.slice(n0).map(d => ({ name: d.name, year: d.year, dates: d.dates.slice().sort(), notes: d.notes })); };
    const a26 = await imp(2026);
    const existing = S.holidayDefs.filter(d => d.id >= 11 && d.id <= 14).map(d => ({ id: d.id, year: d.year, dates: d.dates.slice().sort() }));
    const a27 = await imp(2027), again27 = await imp(2027), a30 = await imp(2030);
    return { a26, a27, again27, a30, msgs, existing, audit: (S.auditLog || []).filter(e => e.action === 'holidayDef.importOfficial').map(e => e.detail) };
  }, { BUILD });
  // 2026: no New Year's (Dec 31, 2026 and Jan 1, 2027 are already held, under other names and Years), no MLK / Presidents' / Juneteenth / Columbus / Veterans
  expect(r.a26.map(d => d.name)).toEqual(['Memorial Day', 'Independence Day', 'Labor Day', 'Thanksgiving', 'Christmas Day']);
  expect(r.a26.every(d => d.year === 2026)).toBe(true);
  expect(r.a26.find(d => d.name === 'Thanksgiving').dates).toEqual(['2026-11-26', '2026-11-28', '2026-11-29']);
  expect(r.msgs[0]).toContain('Thu Nov 26 + Sat–Sun Nov 28–29');            // the confirmation shows the real dates
  expect(r.msgs[0]).toMatch(/Already defined[\s\S]*New Year's[\s\S]*New Year's Eve/);
  // rs-v141: the same import brings the holidays that already exist in line — the New Year's filed under its
  // January year moves to the year that is ending. ("Turkey Day" is not a name the app knows as Thanksgiving:
  // it counts as holding the day, so no second Thanksgiving is created, and it is left exactly as defined.)
  expect(r.msgs[0]).toMatch(/Existing holidays brought in line[\s\S]*“NY” 2027 → filed under 2026/);
  expect(r.existing).toEqual([
    { id: 11, year: 2026, dates: ['2026-12-31'] }, { id: 12, year: 2026, dates: ['2026-12-31'] },
    { id: 13, year: 2026, dates: ['2027-01-01', '2027-01-02', '2027-01-03'] },
    { id: 14, year: 2027, dates: ['2027-11-25'] }]);
  // 2027: New Year's of 2027 = Dec 31, 2027 – Jan 2, 2028 (not Jan 1, 2027); Thanksgiving is held by "Turkey Day"
  expect(r.a27.map(d => d.name)).toEqual(['Memorial Day', 'Independence Day', 'Labor Day', 'Christmas Day', "New Year's"]);
  const ny27 = r.a27.find(d => d.name === "New Year's");
  expect(ny27).toEqual({ name: "New Year's", year: 2027, dates: ['2027-12-31', '2028-01-01', '2028-01-02'], notes: 'Official' });
  expect(r.again27).toEqual([]);                                             // a second import adds nothing
  // 2030: Christmas (Wed) and New Year's (Tue + Wed) share one closest weekend — a block never holds a date another holiday holds
  expect(r.a30.find(d => d.name === 'Christmas Day').dates).toEqual(['2030-12-25', '2030-12-28', '2030-12-29']);
  expect(r.a30.find(d => d.name === "New Year's").dates).toEqual(['2030-12-31', '2031-01-01', '2031-01-04', '2031-01-05']);   // every holiday has a weekend: the next closest
  expect(r.msgs[r.msgs.length - 1]).not.toMatch(/without/);
  expect(r.audit.length).toBe(3);
});

test('Year-end rollover: the six take the target year\'s block and every New Year\'s holiday of the source year becomes ONE "New Year\'s"', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ ir: [[1, 'A', 'South', 1], [2, 'B', 'North', 1]] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    S.holidayDefs = [
      { id: 21, name: 'MLK Jr. Day', year: 2026, dates: ['2026-01-17', '2026-01-18', '2026-01-19'], drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' },
      { id: 22, name: 'Juneteenth', year: 2026, dates: ['2026-06-19', '2026-06-20', '2026-06-21'], drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' },
      { id: 23, name: 'Thanksgiving', year: 2026, dates: ['2026-11-26'], drSlots: 2, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' },
      { id: 24, name: 'Christmas Day', year: 2026, dates: ['2026-12-25', '2026-12-26', '2026-12-27'], drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' },
      { id: 25, name: "New Year's Eve", year: 2026, dates: ['2026-12-31'], drSlots: 1, irSlotsByGroup: { North: 1, South: 2 }, notes: 'Practice holiday' },
      { id: 26, name: 'NY', year: 2026, dates: ['2026-12-31'], drSlots: 3, irSlotsByGroup: { North: 1, South: 1, Riverview: 1 }, notes: '' },
      { id: 27, name: "New Year's Day", year: 2026, dates: ['2027-01-01', '2027-01-02', '2027-01-03'], drSlots: 1, irSlotsByGroup: { North: 0, South: 1 }, notes: 'Official' },
    ];
    _isRestoring = false;
    nav('tools', document.querySelector('.snav-item[data-pg="tools"]'), 'reports'); await wait(50);
    document.getElementById('yr-target').value = '2027'; previewYearRollover(); await wait(20);
    const plan = _yrRolloverPlan.items.map(p => ({ name: p.name, status: p.status, dst: p.dst, reason: p.reason || '', how: p.how || '' }));
    const text = document.getElementById('yr-result').textContent;
    applyYearRollover(); await wait(350);
    const got = S.holidayDefs.filter(d => d.year === 2027).map(d => ({ name: d.name, dates: d.dates.slice().sort(), drSlots: d.drSlots, ir: d.irSlotsByGroup, notes: d.notes }));
    return { plan, text, got, onDec31: S.holidayDefs.filter(d => d.dates.includes('2027-12-31')).length };
  }, { BUILD });
  const by = n => r.got.find(d => d.name === n);
  expect(r.got.map(d => d.name).sort()).toEqual(['Christmas Day', 'Juneteenth', 'MLK Jr. Day', "New Year's", 'Thanksgiving']);
  expect(by('Thanksgiving').dates).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);            // Thursday + its weekend; the Friday stays a regular day
  expect(by('Christmas Day').dates).toEqual(['2027-12-24', '2027-12-25', '2027-12-26']);
  expect(by('MLK Jr. Day').dates).toEqual(['2027-01-16', '2027-01-17', '2027-01-18']);             // the other federal holidays roll over as before
  expect(by('Juneteenth').dates).toEqual(['2027-06-18', '2027-06-19', '2027-06-20']);
  // ONE New Year's 2027: Dec 31, 2027 + Jan 1, 2028 + their weekend; each pool keeps the larger slot count; notes kept
  expect(by("New Year's")).toEqual({ name: "New Year's", dates: ['2027-12-31', '2028-01-01', '2028-01-02'], drSlots: 3,
    ir: { North: 1, South: 2, Riverview: 1 }, notes: 'Practice holiday; Official' });
  expect(r.onDec31).toBe(1);                                                                       // was: two holidays on one Dec 31
  expect(r.plan.filter(p => p.status === 'add').map(p => p.name)).toEqual(['MLK Jr. Day', 'Juneteenth', 'Thanksgiving', 'Christmas Day', "New Year's"]);
  expect(r.plan.filter(p => /Combined into/.test(p.reason)).map(p => p.name)).toEqual(['NY', "New Year's Day"]);
  expect(r.plan.find(p => p.name === "New Year's").how).toMatch(/Dec 31, 2027 \+ Jan 1, 2028[\s\S]*combining “New Year's Eve”, “NY”, “New Year's Day”/);
  expect(r.text).toContain('Combined into “New Year\'s” 2027');
});

test('Bring existing holidays in line, on the live data: exactly the Thanksgiving 2027 weekend and the New Year\'s re-filings; Apply, second Preview, Undo, reload', async ({ page }) => {
  const fx = liveFixture();
  const r = await page.evaluate(async ({ BUILD, fx }) => {
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    new Function('return ' + BUILD)()({ groups: ['North', 'South', 'Riverview'],
      ir: [[200, 'S200', 'South', 1], [201, 'S201', 'South', 1], [203, 'S203', 'South', 1], [205, 'S205', 'South', 1], [206, 'S206', 'South', 0.5], [207, 'S207', 'South', 1],
        [103840, 'S103840', 'South', 1, { startDate: '2027-05-01' }], [26388, 'N26388', 'North', 1], [26392, 'N26392', 'North', 0.5]] });
    const clone = x => JSON.parse(JSON.stringify(x));
    const KEYS = ['holidayDefs', 'holidays', 'irCalls', 'irShifts', 'drShifts', 'weekendCalls'];
    const snap = () => JSON.stringify(KEYS.map(k => S[k]).concat([S.nextId]));
    // another session's save arrives = what a load does (the holiday re-sync runs inside it)
    const load = async () => {
      await window.__rsMockSupabase.__flushFixtureEdits();
      const d = {}; _PERSISTED_KEYS.forEach(k => { if (S[k.key] !== undefined) d[k.key] = clone(S[k.key]); });

      const q0 = _dirtySeq, s0 = snap(); window.__rsMockSupabase.__deliverRevision(d);
      return { saves: _dirtySeq - q0, same: snap() === s0 };
    };
    _isRestoring = true;
    S.holidayDefs = clone(fx.holidayDefs); S.holidays = clone(fx.holidaysIR); S.irCalls = clone(fx.irCallsSample);
    S.nextId = 300000;
    _isRestoring = false; if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    await load(); await wait(30);                                   // settle: the load-time holiday re-sync, as on the live app
    const quietBefore = await load();                               // control: a load that changes nothing saves nothing
    await wait(600);
    const out = { quietBefore };
    const who = () => ({ rows: S.holidays.filter(h => h.date >= '2026-12-31' && h.date <= '2027-01-03').map(h => `${h.id}:${h.name}:${h.date}:${h.group}:${h.physId}`).sort(),
      calls: S.irCalls.filter(c => c.date >= '2026-12-31' && c.date <= '2027-01-03').map(c => `${c.id}:${c.date}:${c.callType}:${c.irGroup}:${c.physId}:${c.notes}`).sort() });
    const before = snap(), whoBefore = who(), audit0 = (S.auditLog || []).length;

    // ── Preview: writes nothing ──
    const q0 = _dirtySeq, u0 = _undoStack.length;
    const plan = previewHolAlign();
    out.previewWrites = { saves: _dirtySeq - q0, undo: _undoStack.length - u0, same: snap() === before };
    out.plan = clone(plan);
    out.text = document.getElementById('holalign-preview').textContent.replace(/\s+/g, ' ');
    out.applyShown = document.getElementById('holalign-apply').style.display !== 'none';

    // ── Apply ──
    await applyHolAlign(); await wait(50);
    const applied = snap();
    const tg = S.holidayDefs.find(d => d.id === 100336);
    out.tgDates = tg.dates.slice();
    out.holderRows = S.holidays.filter(h => h.physId === 103840 && h.name === 'Thanksgiving').map(h => ({ date: h.date, year: h.year, group: h.group, notes: h.notes })).sort((a, b) => a.date < b.date ? -1 : 1);
    out.wk1126 = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26').map(c => ({ physId: c.physId, notes: c.notes }));
    out.has205 = S.irCalls.some(c => c.id === 106103);
    out.daily1125 = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'daily' && c.date === '2027-11-25').map(c => c.physId);
    out.years = S.holidayDefs.filter(d => /new year|^ny$/i.test(d.name)).map(d => `${d.id}:${d.name}:${d.year}`).sort();
    out.rowYears = S.holidays.filter(h => /new year|^ny$/i.test(h.name)).map(h => `${h.id}:${h.name}:${h.date}:${h.year}`).sort();
    out.whoSame = JSON.stringify(who()) === JSON.stringify(whoBefore);
    out.othersSame = ['Christmas Day', 'Memorial Day', 'Independence Day', 'Labor Day'].every(n =>
      JSON.stringify(S.holidayDefs.filter(d => d.name === n)) === JSON.stringify(fx.holidayDefs.filter(d => d.name === n)));
    out.audit = (S.auditLog || []).slice(audit0).filter(e => e.action === 'holiday.align').map(e => e.detail);
    out.unsaved = _dirtySeq > q0;

    // ── a second Preview proposes nothing ──
    const p2 = previewHolAlign();
    out.second = { changes: p2.changes, weekend: p2.weekend.length, year: p2.year.defs.length + p2.year.rows.length,
      applyShown: document.getElementById('holalign-apply').style.display !== 'none' };

    // ── Undo restores exactly ──
    undoLastEdit(); await wait(50);
    out.undone = snap() === before;

    // ── again, then a reload saves nothing ──
    previewHolAlign(); await applyHolAlign(); await wait(50);
    out.reapplied = snap() === applied;
    await wait(600);
    out.reload = await load();
    out.afterReload = snap() === applied;
    return out;
  }, { BUILD, fx });

  expect(r.quietBefore).toEqual({ saves: 0, same: true });
  expect(r.previewWrites).toEqual({ saves: 0, undo: 0, same: true });           // a preview never writes
  // 1. WEEKEND: Thanksgiving 2027 and nothing else (Christmas, Memorial, Independence and Labor Day already have theirs)
  expect(r.plan.weekend.map(w => `${w.name} ${w.year}`)).toEqual(['Thanksgiving 2027']);
  const w = r.plan.weekend[0];
  expect(w.add).toEqual(['2027-11-27', '2027-11-28']);
  expect(w.holders.map(h => ({ group: h.group, physId: h.physId, dates: h.dates }))).toEqual([{ group: 'IR-South', physId: 103840, dates: ['2027-11-27', '2027-11-28'] }]);
  expect(w.displaced.map(c => ({ kind: c.kind, id: c.id, physId: c.physId, date: c.date, group: c.group }))).toEqual([{ kind: 'irCall', id: 106103, physId: 205, date: '2027-11-26', group: 'South' }]);
  expect(w.open).toEqual(expect.arrayContaining(['IR-North']));                 // North holds nothing yet: nothing to extend
  // 2. YEAR: the three New Year's definitions filed under the January year, in date order, with their rows
  expect(r.plan.year.defs.map(m => ({ id: m.id, name: m.name, from: m.from, to: m.to, rows: m.rows.slice().sort() }))).toEqual([
    { id: 97885, name: "New Year's Day", from: 2026, to: 2025, rows: [] },
    { id: 100338, name: 'NY', from: 2027, to: 2026, rows: [106055] },
    { id: 100327, name: "New Year's Day", from: 2027, to: 2026, rows: [106051, 106052, 106053] },
  ]);
  expect(r.plan.year.rows).toEqual([]);
  expect(r.plan.changes).toBe(4);
  // this season's New Year's pieces are left as they are, and the preview says why
  expect(r.plan.info.map(i => `${i.name} ${i.year}`).sort()).toEqual(['NY 2027', "New Year's Day 2027", "New Year's Eve 2026"]);
  expect(r.text).toContain('weekend already held by “New Year\'s Day”');
  expect(r.text).toContain('Sat–Sun Nov 27–28, 2027');
  expect(r.text).toMatch(/Replaces S205, T's regular IR South weekend call of Fri Nov 26 \(Fri→Mon\) with S103840, T's holiday call/);
  expect(r.text).toMatch(/“NY” 2027 → 2026[\s\S]*“New Year's Day” 2027 → 2026/);
  expect(r.applyShown).toBe(true);

  // Apply
  expect(r.tgDates).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.holderRows).toEqual([
    { date: '2027-11-25', year: 2027, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
    { date: '2027-11-27', year: 2027, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
    { date: '2027-11-28', year: 2027, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  ]);
  expect(r.wk1126).toEqual([{ physId: 103840, notes: 'Thanksgiving (Holiday)' }]);   // the holder's holiday weekend call …
  expect(r.has205).toBe(false);                                                      // … in place of 205's regular one
  expect(r.daily1125).toEqual([103840]);
  expect(r.years).toEqual(['100327:New Year\'s Day:2026', '100338:NY:2026', '97885:New Year\'s Day:2025', '98634:New Year\'s Eve:2026']);
  expect(r.rowYears).toEqual([
    '100393:New Year\'s Eve:2026-12-31:2026', '100405:New Year\'s Eve:2026-12-31:2026',
    '106051:New Year\'s Day:2027-01-01:2026', '106052:New Year\'s Day:2027-01-02:2026', '106053:New Year\'s Day:2027-01-03:2026',
    '106055:NY:2026-12-31:2026',
  ]);
  expect(r.whoSame).toBe(true);                                 // nobody's New Year's 2026/27 assignment or call changed
  expect(r.othersSame).toBe(true);
  expect(r.audit.length).toBe(1);                               // one audit entry
  expect(r.audit[0].weekend[0].added).toEqual(['2027-11-27', '2027-11-28']);
  expect(r.audit[0].rowsAdded).toBe(2);
  expect(r.audit[0].rowsRefiled).toBe(4);
  expect(r.unsaved).toBe(true);
  expect(r.second).toEqual({ changes: 0, weekend: 0, year: 0, applyShown: false });
  expect(r.undone).toBe(true);                                  // Undo: everything back exactly, ids included
  expect(r.reapplied).toBe(true);
  expect(r.reload).toEqual({ saves: 0, same: true });           // a reload afterwards saves nothing
  expect(r.afterReload).toBe(true);
});

test('Bring existing holidays in line: a DR holder gets the weekend, a weekend two holidays are closest to goes to one and the other takes the next, history rows are re-filed, nothing is merged or removed', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ groups: ['South'], ir: [[1, 'Ames', 'South', 1], [2, 'Boyd', 'South', 1]], dr: [[11, 'Dana'], [12, 'Eli'], [13, 'Fay']] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    S.holidayDefs = [
      { id: 51, name: 'Thanksgiving', year: 2027, dates: ['2027-11-25'], drSlots: 1, irSlotsByGroup: { South: 1 }, notes: 'Official' },
      { id: 52, name: 'Xmas', year: 2030, dates: ['2030-12-25'], drSlots: 1, irSlotsByGroup: { South: 1 }, notes: '' },                // a Wednesday
      { id: 53, name: "New Year's Eve", year: 2030, dates: ['2030-12-31'], drSlots: 1, irSlotsByGroup: { South: 1 }, notes: '' },      // Tue; Jan 1, 2031 is nobody's yet
      { id: 54, name: 'Day after Thanksgiving', year: 2027, dates: ['2027-11-26'], drSlots: 0, irSlotsByGroup: {}, notes: '' },        // a custom holiday on the gap day: left alone
      { id: 55, name: 'Founders Day', year: 2027, dates: ['2027-03-10'], drSlots: 1, irSlotsByGroup: {}, notes: '' },                  // not a call holiday
      { id: 56, name: 'Memorial Day', year: 2026, dates: ['2026-05-25'], drSlots: 1, irSlotsByGroup: {}, notes: '' },                  // before today
    ];
    S.holidays = [
      { id: 9201, name: 'Thanksgiving', year: 2027, date: '2027-11-25', physId: 11, group: 'DR', sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' },
      { id: 9202, name: "New Year's Day", year: 2023, date: '2023-01-01', physId: 1, group: 'IR-South', notes: 'Imported history' },   // no definition: 2022's New Year's
      { id: 9203, name: "New Year's Eve", year: 2022, date: '2022-12-31', physId: 2, group: 'IR-South', notes: 'Imported history' },   // already under 2022
    ];
    S.weekendCalls = [{ id: 9301, physId: 12, satDate: '2027-11-27', sunDate: '2027-11-28', wshift: 'day', sub: '', notes: 'Auto' },
      { id: 9302, physId: 13, satDate: '2027-11-20', sunDate: '2027-11-21', wshift: 'day', sub: '', notes: 'Auto' }];
    S.drShifts = [{ id: 9401, physId: 13, date: '2027-11-27', shift: '1st', site: 'X', sub: '', notes: '' }, { id: 9402, physId: 13, date: '2027-11-26', shift: '1st', site: 'X', sub: '', notes: '' },
      { id: 9403, physId: 11, date: '2027-11-28', shift: '1st', site: 'X', sub: '', notes: '' }];
    _isRestoring = false; if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    const snap = () => JSON.stringify([S.holidayDefs, S.holidays, S.weekendCalls, S.drShifts, S.irCalls, S.nextId]);
    const before = snap();
    const plan = JSON.parse(JSON.stringify(previewHolAlign()));
    const text = document.getElementById('holalign-preview').textContent.replace(/\s+/g, ' ');
    const untouched = snap() === before;
    await applyHolAlign(); await wait(50);
    const out = { plan, text, untouched };
    out.defs = S.holidayDefs.map(d => `${d.id}:${d.name}:${d.year}:${d.dates.join(',')}`);
    out.dana = S.holidays.filter(h => h.physId === 11).map(h => `${h.name}:${h.year}:${h.date}:${h.group}:${h.wshift}`).sort();
    out.hist = S.holidays.filter(h => h.id === 9202 || h.id === 9203).map(h => `${h.id}:${h.year}:${h.physId}`);
    out.wk = S.weekendCalls.map(w => w.id);
    out.dr = S.drShifts.map(x => x.id).sort();
    out.second = previewHolAlign().changes;
    undoLastEdit(); await wait(50);
    out.undone = snap() === before;
    return out;
  }, { BUILD });
  expect(r.untouched).toBe(true);
  expect(r.plan.weekend.map(w => ({ name: w.name, add: w.add }))).toEqual([
    { name: 'Thanksgiving', add: ['2027-11-27', '2027-11-28'] },
    { name: 'Xmas', add: ['2030-12-28', '2030-12-29'] },               // Wednesday → the weekend after
    { name: "New Year's Eve", add: ['2031-01-01', '2031-01-04', '2031-01-05'] },   // the Jan 1 after it; Dec 28–29 is Christmas's, so the next-closest weekend
  ]);
  expect(r.plan.weekend[0].holders.map(h => [h.group, h.physId, h.dates])).toEqual([['DR', 11, ['2027-11-27', '2027-11-28']]]);
  expect(r.plan.weekend[0].displaced.map(c => [c.kind, c.id])).toEqual([['weekendCall', 9301]]);
  expect(r.plan.weekend[0].open).toEqual(['IR-South']);
  expect(r.plan.info.map(i => i.name)).toEqual([]);
  expect(r.text).not.toMatch(/weekend already held/);
  expect(r.plan.year.defs).toEqual([]);
  expect(r.plan.year.rows.map(x => [x.id, x.from, x.to])).toEqual([[9202, 2023, 2022]]);
  expect(r.text).toContain('Removes the regular DR weekend call of Sat Nov 27');
  // Apply: dates only added, no definition merged or removed, the custom / past / non-call holidays untouched
  expect(r.defs).toEqual(['51:Thanksgiving:2027:2027-11-25,2027-11-27,2027-11-28', '52:Xmas:2030:2030-12-25,2030-12-28,2030-12-29',
    "53:New Year's Eve:2030:2030-12-31,2031-01-01,2031-01-04,2031-01-05", '54:Day after Thanksgiving:2027:2027-11-26', '55:Founders Day:2027:2027-03-10', '56:Memorial Day:2026:2026-05-25']);
  expect(r.dana).toEqual(['Thanksgiving:2027:2027-11-25:DR:day', 'Thanksgiving:2027:2027-11-27:DR:day', 'Thanksgiving:2027:2027-11-28:DR:day']);
  expect(r.hist).toEqual(['9202:2022:1', '9203:2022:2']);              // re-filed under the ending year; same physicians
  expect(r.wk).toEqual([9302]);                                        // the regular DR weekend call of the holiday weekend is gone, the one before stays
  expect(r.dr).toEqual([9402, 9403]);                                  // the existing DR rule: another physician's shift on a holiday date goes; the gap Friday and the holder's own stay
  expect(r.second).toBe(0);
  expect(r.undone).toBe(true);
});

test('Auto-Assign for 2027 draws the New Year\'s of Dec 31, 2027, never the 2026/27 one; New Year\'s names share one history; the block gap and the count work with a hole', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ groups: ['South'], ir: [[1, 'Ames', 'South', 1], [2, 'Boyd', 'South', 1], [3, 'Cole', 'South', 1]] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    const off = officialUSHolidays(2027);
    const mkDef = (id, h) => ({ id, name: h.name, year: 2027, dates: h.dates.slice(), drSlots: 0, irSlotsByGroup: { South: 1 }, notes: 'Official' });
    _isRestoring = true;
    S.holidayDefs = [
      mkDef(31, off.find(h => /new year/i.test(h.name))),                                    // New Year's 2027 first: nobody holds a 2027 block yet
      { id: 30, name: "New Year's Day", year: 2027, dates: ['2027-01-01', '2027-01-02', '2027-01-03'], drSlots: 0, irSlotsByGroup: { South: 1 }, notes: 'Official' },   // 2026's, filed the old way
      mkDef(32, off.find(h => h.name === 'Thanksgiving')),
      { id: 33, name: 'Deer Day', year: 2027, dates: ['2027-12-01'], drSlots: 0, irSlotsByGroup: { South: 1 }, notes: '' },   // 3 days after the Sunday of Thanksgiving weekend
    ];
    S.holidays = [
      // history: Ames worked BOTH pieces of the New Year's of 2025; Boyd worked "NY" of 2024; Cole has never had a New Year's
      { id: 9001, name: "New Year's Eve", year: 2025, date: '2025-12-31', physId: 1, group: 'IR-South', notes: 'Imported history' },
      { id: 9002, name: "New Year's Day", year: 2025, date: '2026-01-01', physId: 1, group: 'IR-South', notes: 'Imported history' },
      { id: 9003, name: 'NY', year: 2024, date: '2024-12-31', physId: 2, group: 'IR-South', notes: 'Imported history' },
      { id: 9005, name: 'Deer Day', year: 2027, date: '2027-12-01', physId: 1, group: 'IR-South', notes: 'picked' },
      // Boyd holds the New Year's of Jan 1–3, 2027 — 2026's — still filed under 2027, as on the live practice
      { id: 9006, name: "New Year's Day", year: 2027, date: '2027-01-01', physId: 2, group: 'IR-South', notes: 'Imported history' },
      { id: 9007, name: "New Year's Day", year: 2027, date: '2027-01-02', physId: 2, group: 'IR-South', notes: 'Imported history' },
      { id: 9008, name: "New Year's Day", year: 2027, date: '2027-01-03', physId: 2, group: 'IR-South', notes: 'Imported history' },
    ];
    _isRestoring = false; if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    const out = {};
    // one New Year = one holiday call, in the lottery's history and in the Counter
    out.amesBlocks2025 = _holBlockCount(1, 'IR-South', 2025);
    out.total2025 = _holBlockTotal('IR-South', 2025);
    out.boyd = [_holBlockCount(2, 'IR-South', 2027), _holBlockCount(2, 'IR-South', 2026)];     // the 2026/27 New Year's is not a 2027 block
    out.career = _holCareerDataBeforeYear('IR-South', 2027).map(d => ({ id: d.p.id, act: d.actTot }));
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
    holTab('counter', document.querySelectorAll('#hol-tabs .tab')[3]); await wait(20);
    document.getElementById('hcg').value = 'IR-South'; document.getElementById('hcy').value = '2025'; renderHolCounter();
    const row = [...document.querySelectorAll('#hol-counter tbody tr')].find(tr => /Ames/.test(tr.textContent));
    out.counterAmes = row ? row.querySelector('td[style*="font-weight:800"]').textContent.trim() : null;
    out.counterTags = row ? row.textContent.replace(/\s+/g, ' ') : '';
    // the 2027 draw, a dozen times
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'all'; document.getElementById('haa-mode').value = 'weighted';
    const d0 = _dirtySeq;
    out.draws = [];
    for (let i = 0; i < 12; i++) {
      previewHolRandom();
      out.draws.push(_holRandomPreview.map(a => ({ defId: a.defId, name: a.defName, year: a.year, physId: a.physId, dates: a.dates.slice().sort() })));
    }
    out.previewSaves = _dirtySeq - d0;
    out.box = document.getElementById('haa-box').textContent.replace(/\s+/g, ' ');
    await applyHolRandom(); await wait(100);
    out.nyRows = S.holidays.filter(h => h.name === "New Year's").map(h => `${h.date}:${h.year}`).sort();
    out.jan2027 = S.holidays.filter(h => h.date >= '2027-01-01' && h.date <= '2027-01-03').length;
    const tgHolder = (S.holidays.find(h => h.name === 'Thanksgiving' && h.year === 2027) || {}).physId;
    out.tgRows = S.holidays.filter(h => h.name === 'Thanksgiving' && h.year === 2027).map(h => h.date).sort();
    out.tgHolder = tgHolder; out.tgCount = _holBlockCount(tgHolder, 'IR-South', 2027);
    out.wkCall1231 = S.irCalls.filter(c => c.callType === 'weekend' && c.date === '2027-12-31').map(c => c.notes);
    return out;
  }, { BUILD });
  expect(r.amesBlocks2025).toBe(1);                                  // two pieces of ONE New Year = one holiday call (was 2)
  expect(r.total2025).toBe(1);                                       // one New Year's, not "New Year's Eve" + "New Year's Day"
  expect(r.boyd).toEqual([0, 1]);                                    // 2027 does not look at the New Year's of Dec 31, 2026 + Jan 1, 2027
  expect(r.career.find(c => c.id === 1).act).toBe(1);
  expect(r.counterAmes).toBe('1');
  expect(r.previewSaves).toBe(0);
  for (const draw of r.draws) {
    const ny = draw.filter(a => /new year/i.test(a.name));
    expect(ny.map(a => ({ defId: a.defId, year: a.year, dates: a.dates }))).toEqual([{ defId: 31, year: 2027, dates: ['2027-12-31', '2028-01-01', '2028-01-02'] }]);
    expect(draw.some(a => a.defId === 30 || a.dates.some(d => d <= '2027-01-07'))).toBe(false);   // never the 2026/27 one
    // "NY", New Year's Eve and New Year's Day are one history: only Cole has never had a New Year's, so it is his
    expect(ny[0].physId).toBe(3);
    // Thanksgiving = Thu Nov 25 + Sat–Sun Nov 27–28: its Sunday is 3 days before Ames's Dec 1 holiday (block gap 3)
    const tg = draw.find(a => a.name === 'Thanksgiving');
    expect(tg.dates).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
    // … and Cole now has a 2027 block, so it goes to Boyd: his 2026/27 New Year's is not counted as one
    expect(tg.physId).toBe(2);
  }
  expect(r.box).toMatch(/Left out of this draw: “New Year's Day” \(Fri–Sun Jan 1–3, 2027\)[\s\S]*New Year's of 2026/);
  expect(r.nyRows).toEqual(['2027-12-31:2027', '2028-01-01:2027', '2028-01-02:2027']);
  expect(r.jan2027).toBe(3);                                          // Boyd's three days, untouched
  expect(r.tgRows).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.tgHolder).toBe(2);
  expect(r.tgCount).toBe(1);                                          // three days with a hole: one holiday call
  expect(r.wkCall1231).toEqual(["New Year's (Holiday)"]);             // the holder takes the weekend call of Fri Dec 31, 2027
});

test('IR call: the holiday weekend goes to the holiday holder and is nobody\'s regular share; DR weekend auto-assign skips it; gap days stay regular', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ groups: ['South'], ir: [[1, 'Ames', 'South', 1], [2, 'Boyd', 'South', 1], [3, 'Cole', 'South', 1], [4, 'Dunn', 'South', 1], [5, 'Epps', 'South', 1]],
      dr: [[11, 'Dana'], [12, 'Eli'], [13, 'Fay'], [14, 'Gus']] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    _isRestoring = true;
    S.holidayDefs = officialUSHolidays(2027).map((h, i) => ({ id: 40 + i, name: h.name, year: 2027, dates: h.dates.slice(), drSlots: 1, irSlotsByGroup: { South: 1 }, notes: 'Official' }));
    const tg = S.holidayDefs.find(d => d.name === 'Thanksgiving');
    S.holidays = tg.dates.map((date, i) => ({ id: 9100 + i, name: 'Thanksgiving', year: 2027, date, physId: 1, group: 'IR-South', notes: 'Auto-lottery (weighted)' }));
    S.wkndNeeds = { '': { day: 1, swing: 0 } };
    _isRestoring = false; if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    _resyncAllHolidaysCore();                                           // what every load does
    if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
    const out = {};
    out.tgDates = tg.dates.slice();
    out.holCalls = S.irCalls.filter(c => c.physId === 1).map(c => `${c.callType}:${c.date}:${c.notes}`).sort();
    out.holWk = ['2027-11-26', '2027-12-31', '2027-05-28', '2027-07-02', '2027-09-03', '2027-12-24'].map(f => _irHolidayWeekend(f, 'South'));
    out.regWk = ['2027-11-19', '2027-12-03', '2027-12-17'].map(f => _irHolidayWeekend(f, 'South'));
    const wkSlots = _irYearSlots('weekend', 2027, 'South'), dSlots = _irYearSlots('daily', 2027, 'South');
    out.nWk = wkSlots.length;
    out.wkHas = ['2027-11-26', '2027-12-31'].map(f => wkSlots.includes(f));
    out.dailyHas = { thu1125: dSlots.includes('2027-11-25'), wed1124: dSlots.includes('2027-11-24'), mon1129: dSlots.includes('2027-11-29'), thu1230: dSlots.includes('2027-12-30') };
    const sh = _irFairShares(S.physicians.filter(p => p.irFte > 0), wkSlots, 'weekend').base;
    out.shareSum = Math.round(Object.values(sh).reduce((a, b) => a + b, 0) * 1000) / 1000;
    out.gapFri = { blackout: isHolidayBlackout('2027-11-26'), sat: isHolidayBlackout('2027-11-27'), sun: isHolidayBlackout('2027-11-28') };
    // the annual 2027 IR call build
    nav('ir-auto', document.querySelector('.snav-item[data-pg="ir-auto"]'));
    const yr = document.getElementById('ira-yr');
    if (![...yr.options].some(o => o.value === '2027')) { const o = document.createElement('option'); o.value = '2027'; o.textContent = '2027'; yr.appendChild(o); }
    yr.value = '2027'; document.getElementById('ira-period').value = 'year'; _iraTogglePeriodInputs();
    document.getElementById('ira-type').value = 'both'; document.getElementById('ira-grp').value = 'both';
    S.iraPreview = []; previewIRAA();
    await wait(250);
    for (let i = 0; i < 600 && document.getElementById('iraa-progress'); i++) await wait(50);
    await wait(100);
    const pv = (S.iraPreview || []).filter(a => a.irGroup === 'South');
    out.built = { weekend: pv.filter(a => a.callType === 'weekend').length, daily: pv.filter(a => a.callType === 'daily').length };
    out.onHolWk = pv.filter(a => a.callType === 'weekend' && ['2027-11-26', '2027-12-31', '2027-05-28', '2027-07-02', '2027-09-03', '2027-12-24'].includes(a.date)).length;
    out.onHolDay = pv.filter(a => a.callType === 'daily' && a.date === '2027-11-25').length;
    out.gapDays = ['2027-11-24', '2027-11-29', '2027-12-30'].map(d => pv.filter(a => a.callType === 'daily' && a.date === d).length);
    // the holder is not put back-to-back around the holiday (the builder's own adjacency rules)
    out.holderAround = pv.filter(a => a.physId === 1 && ((a.callType === 'daily' && ['2027-11-24', '2027-11-29', '2027-11-30'].includes(a.date))
      || (a.callType === 'weekend' && ['2027-11-19', '2027-12-03'].includes(a.date)))).map(a => a.callType + ':' + a.date);
    out.perPhys = S.physicians.filter(p => p.irFte > 0).map(p => ({ id: p.id, wk: pv.filter(a => a.physId === p.id && a.callType === 'weekend').length, share: sh[p.id] }));
    // DR: the weekend auto-assign leaves the holiday weekends to holiday call; the lottery draws the block as one unit
    const wk = _wkndPlanRange('2027-11-01', '2028-01-31');
    const sats = [...new Set(wk.plan.concat(wk.gaps).map(a => a.satDate))].sort();          // weekends the builder staffs or posts as open
    out.drSkips = ['2027-11-27', '2027-12-25', '2028-01-01'].map(s => sats.includes(s));
    out.drKeeps = ['2027-11-20', '2027-12-04', '2027-12-18'].map(s => sats.includes(s));
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
    document.getElementById('haa-year').value = '2027';
    const g = document.getElementById('haa-grp'); if (![...g.options].some(o => o.value === 'DR')) { const o = document.createElement('option'); o.value = 'DR'; o.textContent = 'DR'; g.appendChild(o); }
    g.value = 'DR'; document.getElementById('haa-mode').value = 'weighted';
    _isRestoring = true; S.drShifts = [{ id: 9300, physId: 14, date: '2027-11-26', shift: '1st', site: 'X', sub: '', notes: '' }]; _isRestoring = false;   // a regular DR shift on the gap Friday
    previewHolRandom();
    const dtg = _holRandomPreview.find(a => a.defName === 'Thanksgiving' && a.group === 'DR');
    out.drDraw = dtg ? dtg.dates.slice().sort() : null;
    await applyHolRandom(); await wait(100);
    out.drRows = S.holidays.filter(h => h.group === 'DR' && h.name === 'Thanksgiving').map(h => h.date).sort();
    out.drHolders = new Set(S.holidays.filter(h => h.group === 'DR' && h.name === 'Thanksgiving').map(h => h.physId)).size;
    out.gapShiftKept = S.drShifts.some(s => s.id === 9300);
    return out;
  }, { BUILD });
  expect(r.tgDates).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  // the holder: the weekday holiday call AND the weekend call dated that Friday
  expect(r.holCalls).toEqual(['daily:2027-11-25:Thanksgiving (Holiday)', 'weekend:2027-11-26:Thanksgiving (Holiday)']);
  expect(r.holWk).toEqual([true, true, true, true, true, true]);      // Thanksgiving weekend, the weekend of Fri Dec 31, 2027, and the other four
  expect(r.regWk).toEqual([false, false, false]);
  expect(r.nWk).toBe(53 - 6);                                         // 53 Fridays in 2027, six holiday weekends
  expect(r.wkHas).toEqual([false, false]);
  expect(r.dailyHas).toEqual({ thu1125: false, wed1124: true, mon1129: true, thu1230: true });   // gap days and the days around are regular call
  expect(r.shareSum).toBe(47);                                        // the holiday weekends are in nobody's fair share
  expect(r.gapFri).toEqual({ blackout: false, sat: true, sun: true });
  expect(r.onHolWk).toBe(0);                                          // the builder leaves them to holiday call
  expect(r.onHolDay).toBe(0);
  expect(r.built.weekend).toBe(47);
  expect(r.gapDays).toEqual([1, 1, 1]);
  expect(r.holderAround).toEqual([]);
  r.perPhys.forEach(p => expect(p.wk, `physician ${p.id} weekends vs share ${p.share.toFixed(1)}`).toBeLessThanOrEqual(Math.ceil(p.share) + 1));
  expect(r.drSkips).toEqual([false, false, false]);                   // Thanksgiving, Christmas and New Year's weekends: holiday call
  expect(r.drKeeps).toEqual([true, true, true]);
  expect(r.drDraw).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);   // the DR block is drawn as one unit …
  expect(r.drRows).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);
  expect(r.drHolders).toBe(1);
  expect(r.gapShiftKept).toBe(true);                                  // … and the Friday after Thanksgiving stays a regular DR day
});

test('a block with a hole is shown by its real dates, never as first → last', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ groups: ['South'], ir: [[1, 'Ames', 'South', 1], [2, 'Boyd', 'South', 1]], dr: [[11, 'Dana'], [12, 'Eli']] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const msgs = []; window.confirm = m => { msgs.push(String(m)); return true; }; window.alert = () => {}; window.prompt = () => '2027';
    const out = {};
    out.fmt = [_holFmtDates(['2027-11-25', '2027-11-27', '2027-11-28']), _holFmtDates(['2027-12-31', '2028-01-01', '2028-01-02']),
      _holFmtDates(['2030-12-28', '2030-12-29', '2030-12-31', '2031-01-01']), _holFmtDates(['2027-12-24', '2027-12-25', '2027-12-26'], true), _holFmtDates(['2027-07-04'])];
    // official preview + import confirmation
    document.getElementById('holoff-year').value = '2027';
    previewOfficialHolidays();
    out.preview = document.getElementById('holoff-preview').textContent.replace(/\s+/g, ' ');
    importOfficialHolidays();
    out.confirm = msgs[0] || '';
    _isRestoring = true;
    S.holidayDefs.forEach(d => { d.drSlots = d.name === 'Thanksgiving' ? 1 : 0; d.irSlotsByGroup = { South: d.name === 'Thanksgiving' ? 1 : 0 }; });
    _isRestoring = false;
    // lottery preview
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
    holTab('autoassign', document.querySelectorAll('#hol-tabs .tab')[2]); await wait(20);
    document.getElementById('haa-year').value = '2027'; document.getElementById('haa-grp').value = 'all'; document.getElementById('haa-mode').value = 'weighted';
    const order0 = JSON.stringify(S.holidayDefs.map(d => d.dates));
    previewHolRandom();
    out.lottery = document.getElementById('haa-box').textContent.replace(/\s+/g, ' ');
    out.datesUntouched = JSON.stringify(S.holidayDefs.map(d => d.dates)) === order0;
    await applyHolRandom(); await wait(100);
    // exports
    const sheets = {}; let xls = null;
    window._xlsxDownload = (name, list) => { sheets[name] = list; };
    window._xlsDownload = (name, header, rows) => { xls = rows; };
    exportHolidayXls();
    out.xlsDates = (xls || []).map(row => row[0]);
    exportAllCallWorkbook('2027');
    const all = (sheets['All_Call_2027'] || []).find(s => s.name === 'Holiday call');
    out.allCall = all ? all.rows.slice(1).filter(row => /Thanksgiving/.test(row[4])).map(row => [row[0], row[1], row[2], row[3]]) : null;
    return out;
  }, { BUILD });
  expect(r.fmt).toEqual(['Thu Nov 25 + Sat–Sun Nov 27–28', 'Fri Dec 31, 2027 – Sun Jan 2, 2028',
    'Sat–Sun Dec 28–29, 2030 + Tue Dec 31, 2030 – Wed Jan 1, 2031', 'Fri–Sun Dec 24–26, 2027', 'Sun Jul 4']);
  expect(r.preview).toContain('Thanksgiving — Thu Nov 25 + Sat–Sun Nov 27–28');
  expect(r.preview).toContain("New Year's — Fri Dec 31, 2027 – Sun Jan 2, 2028");
  expect(r.preview).not.toContain('→');
  expect(r.preview).not.toMatch(/MLK|Presidents|Juneteenth|Columbus|Veterans/);
  expect(r.confirm).toContain('• Thanksgiving: Thu Nov 25 + Sat–Sun Nov 27–28, 2027');
  expect(r.lottery).toContain('Thu Nov 25 + Sat–Sun Nov 27–28, 2027');
  expect(r.datesUntouched).toBe(true);
  expect(r.xlsDates.length).toBeGreaterThan(0);
  r.xlsDates.forEach(d => expect(d).toBe('2027-11-25 + 2027-11-27 – 2027-11-28'));        // was "2027-11-25 – 2027-11-28"
  // rs-v144 (audit F22): updated on purpose. The All Call workbook no longer writes a block with a hole as ONE row
  // From Thu To Sun with the hole only in the free-text "Days" cell — the From–To range took in Fri Nov 26, a regular
  // day nobody holds. It is one row per run of consecutive days now, so From and To are real dates. This asserted
  // ['2027-11-25', '2027-11-28', 'Thu + Sat–Sun', 'DR holiday call'].
  expect([...new Set(r.allCall.filter(row => row[3] === 'DR holiday call').map(row => row.join(' | ')))].sort())
    .toEqual(['2027-11-25 | 2027-11-25 | Thu | DR holiday call', '2027-11-27 | 2027-11-28 | Sat–Sun | DR holiday call']);
});

test('the Year of a New Year\'s holiday is the year that is ending wherever the app derives or defaults one @today=2027-12-28', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ groups: ['South'], ir: [[1, 'Ames', 'South', 1], [2, 'Boyd', 'South', 1]] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const msgs = []; window.confirm = m => { msgs.push(String(m)); return true; }; window.alert = () => {};
    const out = {};
    out.season = [
      _holdefSeasonYear(['2027-12-31', '2028-01-01', '2028-01-02'], "New Year's"),     // 2027
      _holdefSeasonYear(['2028-01-01'], "New Year's Day"),                              // 2027: Jan 1's year minus one
      _holdefSeasonYear(['2026-12-31'], 'NY'),                                          // 2026
      _holdefSeasonYear(['2028-12-30', '2028-12-31', '2029-01-01'], ''),                // 2028
      _holdefSeasonYear(['2028-01-02'], "New Year's"),                                  // 2027: the Sunday of its weekend
      _holdefSeasonYear(['2026-12-31'], 'NY 2027'),                                     // 2026 (updated on purpose, rs-v153: a New Year's name with its January year; was 2027)
      _holdefSeasonYear(['2027-12-24', '2027-12-25', '2027-12-26'], 'Christmas Day'),   // 2027
      _holdefSeasonYear(['2027-12-25', '2027-12-31', '2028-01-01'], 'Winter break'),    // 2027
    ];
    out.defaultYear = _holdefDefaultYear();                                             // Dec 28, 2027: still 2027
    out.inSeason = [_holdefInSeason('2026-12-31', 2027), _holdefInSeason('2028-01-02', 2027), _holdefInSeason('2028-01-08', 2027)];   // permissive: old data still validates
    // Define form: the Year follows the dates
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
    holTab('define', document.querySelectorAll('#hol-tabs .tab')[0]); await wait(20);
    cancelHolDef();
    out.formDefault = document.getElementById('holdef-year').value;
    document.getElementById('holdef-name').value = "New Year's"; document.getElementById('holdef-name').dispatchEvent(new Event('input'));
    for (const d of ['2027-12-31', '2028-01-01', '2028-01-02']) { document.getElementById('holdef-add-date').value = d; holdefAddDate(); }
    out.formYear = document.getElementById('holdef-year').value;
    submitHolDef(); await wait(30);
    out.def = S.holidayDefs.map(d => `${d.name}:${d.year}`);
    // Assign form: a New Year's Day assignment on Jan 1, 2028 with the Year box on 2028 and no definition of that name
    holTab('assignments', document.querySelectorAll('#hol-tabs .tab')[1]); await wait(20);
    const sel = document.getElementById('hol-phys');
    [1, 2].forEach(id => { if (![...sel.options].some(o => o.value === String(id))) { const o = document.createElement('option'); o.value = String(id); o.textContent = String(id); sel.appendChild(o); } });
    const assign = (pid, name, date, box) => {
      sel.value = String(pid); document.getElementById('hol-yr').value = String(box); document.getElementById('hol-date').value = date;
      document.getElementById('hol-grp').value = 'IR-South'; document.getElementById('hol-name').value = name; addHoliday();
      const h = S.holidays[S.holidays.length - 1] || {}; return { name: h.name, year: h.year, date: h.date };
    };
    out.a1 = assign(1, "New Year's Day", '2028-01-01', 2028);
    out.a2 = assign(2, "new year's", '2028-01-02', 2028);          // the definition's own name and Year
    out.a3 = assign(2, 'NYE', '2026-12-31', 2027);
    await wait(50);
    // (k) the bulk clears leave an audit entry
    _isRestoring = true;
    S.irCalls = [{ id: 1, physId: 1, date: '2027-03-02', callType: 'daily', irGroup: 'South', site: '', notes: 'Auto' }, { id: 2, physId: 2, date: '2027-03-05', callType: 'weekend', irGroup: 'South', site: '', notes: 'Auto' }];
    S.irShifts = [{ id: 3, physId: 1, date: '2027-03-02', shift: '1st', site: 'X', notes: '' }];
    S.drShifts = [{ id: 4, physId: 1, date: '2027-03-02', shift: '1st', site: 'X', notes: '' }, { id: 5, physId: 2, date: '2027-03-03', shift: '1st', site: 'X', notes: '' }, { id: 6, physId: 2, date: '2027-03-04', shift: '1st', site: 'X', notes: '' }];
    _isRestoring = false;
    window._rsConfirm = async () => true;
    const a0 = (S.auditLog || []).length;
    await clearIRCalls('all'); clearIRShifts('all'); clearDRShifts('all'); await wait(50);
    out.left = [S.irCalls.length, S.irShifts.length, S.drShifts.length];
    out.audit = (S.auditLog || []).slice(a0).filter(e => /\.clear$/.test(e.action)).map(e => ({ action: e.action, count: e.detail.count, scope: e.detail.scope }));
    return out;
  }, { BUILD });
  expect(r.season).toEqual([2027, 2027, 2026, 2028, 2027, 2026, 2027, 2027]);
  expect(r.defaultYear).toBe(2027);                              // was 2028 once Christmas had passed
  expect(r.inSeason).toEqual([true, true, false]);
  expect(r.formDefault).toBe('2027');
  expect(r.formYear).toBe('2027');                               // was 2028: the January year
  expect(r.def).toEqual(["New Year's:2027"]);
  expect(r.a1).toEqual({ name: "New Year's Day", year: 2027, date: '2028-01-01' });
  expect(r.a2).toEqual({ name: "New Year's", year: 2027, date: '2028-01-02' });
  expect(r.a3).toEqual({ name: 'NYE', year: 2026, date: '2026-12-31' });
  expect(r.left).toEqual([0, 0, 0]);
  expect(r.audit).toEqual([{ action: 'irCall.clear', count: 2, scope: 'all months' }, { action: 'irShift.clear', count: 1, scope: 'all IR shifts' },
    { action: 'drShift.clear', count: 3, scope: 'all DR shifts' }]);
});

// ── found by review of the first build ──

test('a year left without a New Year\'s is said, never silent: the tool, Auto-Assign and the rollover point to Import official holidays, and after it 2027 draws Dec 31, 2027 + Jan 1, 2028', async ({ page }) => {
  // The owner: "for the year of 2027 you should be assigning nye 2027 and ny 2028 … dont look at the previous year
  // newyears combo". On the live data the only New Year's filed under 2027 is the 2026/27 one; once it is filed
  // under 2026, 2027 has none until it is imported. Nothing said so: Auto-Assign 2027 drew ten holidays and no
  // New Year's, and rolling 2027 → 2028 copied five holidays and no New Year's.
  const fx = liveFixture();
  const r = await page.evaluate(async ({ BUILD, fx }) => {
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    new Function('return ' + BUILD)()({ groups: ['North', 'South', 'Riverview'],
      ir: [[200, 'S200', 'South', 1], [201, 'S201', 'South', 1], [203, 'S203', 'South', 1], [205, 'S205', 'South', 1], [206, 'S206', 'South', 0.5], [207, 'S207', 'South', 1],
        [103840, 'S103840', 'South', 1, { startDate: '2027-05-01' }], [26388, 'N26388', 'North', 1], [26392, 'N26392', 'North', 0.5], [26390, 'N26390', 'North', 1]],
      dr: [[301, 'D301'], [302, 'D302'], [303, 'D303'], [304, 'D304']] });
    const clone = x => JSON.parse(JSON.stringify(x));
    const txt = id => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
    const snap = () => JSON.stringify(['holidayDefs', 'holidays', 'irCalls', 'irShifts', 'drShifts', 'weekendCalls'].map(k => S[k]).concat([S.nextId]));
    _isRestoring = true;
    S.holidayDefs = clone(fx.holidayDefs); S.holidays = clone(fx.holidaysIR); S.irCalls = clone(fx.irCallsSample); S.nextId = 300000;
    _isRestoring = false; if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    const isNY = n => /new year|^ny$/i.test(n);
    const tabs = () => document.querySelectorAll('#hol-tabs .tab');
    // a preview never writes: no save queued, no undo step, the data unchanged (measured around the preview itself —
    // opening the Tools page for the first time saves a page setting of its own)
    const writes = [];
    const quiet = fn => { const q = _dirtySeq, u = _undoStack.length, s = snap(); const v = fn(); writes.push(`${_dirtySeq - q}/${_undoStack.length - u}/${snap() === s}`); return v; };
    const tool = async () => { nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30); holTab('define', tabs()[0]); await wait(20);
      const p = quiet(() => previewHolAlign()); return { changes: p.changes, noNY: clone(p.noNY || null), text: txt('holalign-preview'), applyShown: document.getElementById('holalign-apply').style.display !== 'none' }; };
    const lottery = async year => { nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30); holTab('autoassign', tabs()[2]); await wait(20);
      const y = document.getElementById('haa-year');
      if (y.tagName === 'SELECT' && ![...y.options].some(o => o.value === String(year))) { const o = document.createElement('option'); o.value = String(year); o.textContent = String(year); y.appendChild(o); }
      y.value = String(year); document.getElementById('haa-grp').value = 'all'; document.getElementById('haa-mode').value = 'weighted';
      quiet(() => previewHolRandom()); await wait(20);
      return { n: _holRandomPreview.length, ny: _holRandomPreview.filter(a => isNY(a.defName)).map(a => `${a.defName}|${a.year}|${a.group}|${a.dates.slice().sort().join(',')}`).sort(), text: txt('haa-box') }; };
    const rollover = async target => { nav('tools', document.querySelector('.snav-item[data-pg="tools"]'), 'reports'); await wait(50);
      document.getElementById('yr-target').value = String(target); quiet(() => previewYearRollover()); await wait(20);
      return { adds: _yrRolloverPlan.items.filter(p => p.status === 'add').map(p => `${p.name}:${p.dst.join(',')}`), text: txt('yr-result') }; };
    const out = {};

    // ── before Apply: the tool's preview already says what 2027 will lack ──
    out.before = await tool();

    // ── Apply ──
    await applyHolAlign(); await wait(60);
    out.applied = txt('holalign-preview');
    out.ny2027Defs = S.holidayDefs.filter(d => d.year === 2027 && isNY(d.name)).length;
    out.second = await tool();                               // a second Preview proposes nothing — and still says it
    out.lot27 = await lottery(2027);
    out.lot26 = await lottery(2026);                         // 2026 has its New Year's (Dec 31, 2026 is held): no such note
    out.roll28 = await rollover(2028);

    // ── Import official holidays 2027: adds the New Year's of 2027 and nothing else ──
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30); holTab('define', tabs()[0]); await wait(20);
    const n0 = S.holidayDefs.length;
    document.getElementById('holoff-year').value = '2027'; importOfficialHolidays(); await wait(30);
    out.imported = S.holidayDefs.slice(n0).map(d => `${d.name}|${d.year}|${d.dates.slice().sort().join(',')}`);
    out.afterTool = await tool();
    out.afterLot27 = await lottery(2027);
    out.afterRoll28 = await rollover(2028);
    out.writes = writes;
    return out;
  }, { BUILD, fx });

  const SAYS = /2027 has no New Year's holiday[\s\S]*nothing holds Dec 31, 2027 or Jan 1, 2028[\s\S]*Import official holidays/;
  // the tool: still exactly the four changes; the missing New Year's is a note, not a change it makes
  expect(r.before.text).toMatch(SAYS);
  expect(r.before.changes).toBe(4);
  expect(r.before.noNY).toEqual([{ year: 2027, moved: true }]);
  expect(r.before.text).toContain("the New Year's filed under 2027 is 2026's");
  expect(r.applied).toMatch(/✓ Applied: 1 holiday got its weekend[\s\S]*3 New Year's re-filings/);
  expect(r.applied).toMatch(/2027 has no New Year's holiday now[\s\S]*Dec 31, 2027 or Jan 1, 2028[\s\S]*Import official holidays above, Year 2027/);
  expect(r.ny2027Defs).toBe(0);                              // the tool itself creates no holiday
  expect(r.second.changes).toBe(0);
  expect(r.second.applyShown).toBe(false);
  expect(r.second.text).toContain('Nothing to change');
  expect(r.second.text).toMatch(SAYS);
  // Auto-Assign 2027: no New Year's to draw — and it says which one and where to add it
  expect(r.lot27.n).toBeGreaterThan(0);
  expect(r.lot27.ny).toEqual([]);
  expect(r.lot27.text).toMatch(/No New Year's in this draw: the New Year's of 2027 — Dec 31, 2027 \+ Jan 1, 2028 — is not defined yet[\s\S]*Import official holidays \(Year 2027\)/);
  expect(r.lot26.text).not.toMatch(/No New Year's in this draw/);
  // year-end rollover 2027 → 2028: five holidays, no New Year's — said, for 2028 and for 2027
  expect(r.roll28.adds.map(a => a.split(':')[0]).sort()).toEqual(['Christmas Day', 'Independence Day', 'Labor Day', 'Memorial Day', 'Thanksgiving']);
  expect(r.roll28.text).toMatch(/No New Year's 2028 in this plan[\s\S]*nothing holds Dec 31, 2028 or Jan 1, 2029[\s\S]*Import official holidays \(Year 2028\)/);
  expect(r.roll28.text).toMatch(/2027 has no New Year's either \(Dec 31, 2027 \+ Jan 1, 2028\)/);
  // the import adds exactly the New Year's of 2027 …
  expect(r.imported).toEqual(["New Year's|2027|2027-12-31,2028-01-01,2028-01-02"]);
  // … and then nothing is missing: the tool is quiet, the 2027 draw assigns it in every staffed pool, the rollover carries one
  expect(r.afterTool.noNY).toEqual([]);
  expect(r.afterTool.text).not.toMatch(/has no New Year's holiday/);
  expect(r.afterLot27.ny).toEqual(['DR', 'IR-North', 'IR-South'].map(g => `New Year's|2027|${g}|2027-12-31,2028-01-01,2028-01-02`));
  expect(r.afterLot27.text).not.toMatch(/No New Year's in this draw/);
  expect(r.afterRoll28.adds).toContain("New Year's:2028-12-30,2028-12-31,2029-01-01");
  expect(r.afterRoll28.text).not.toMatch(/No New Year's 2028 in this plan/);
  expect(r.writes).toEqual(Array(8).fill('0/0/true'));       // none of the eight previews wrote anything
});

test('history import: a New Year\'s row without a date is the day its name and Year say — "New Year\'s Day 2023" is Jan 1, 2023, the New Year\'s of 2022 — and two different New Years stay two', async ({ page }) => {
  const r = await page.evaluate(async ({ BUILD }) => {
    new Function('return ' + BUILD)()({ ir: [[1, 'Ames', 'South', 1], [2, 'Boyd', 'South', 1], [3, 'Cole', 'South', 1], [4, 'Dunn', 'South', 1], [7, 'Gray', 'North', 1], [8, 'Hale', 'North', 1]] });
    const wait = ms => new Promise(res => setTimeout(res, ms));
    window.confirm = () => true; window.alert = () => {};
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
    holTab('define', document.querySelectorAll('#hol-tabs .tab')[0]); await wait(20);
    const run = async (lines, header) => {
      _holHistParsed = null;
      const csv = [header || 'Physician,Holiday,Year,Shift,Subspecialty,Group,Dates'].concat(lines).join('\n');
      await previewHolHistImport({ files: [new File([csv], 'hist.csv', { type: 'text/csv' })], value: '' });
      for (let i = 0; i < 100 && !_holHistParsed; i++) await wait(50);
      const parsed = (_holHistParsed || []).map(e => `${e.rawName}|${e.holName}|${e.year}|${(e.dates || []).join(',')}|${e.status}`);
      if (!header) { await applyHolHistImport(); await wait(60); }
      return parsed;
    };
    const out = {};
    out.parsed = await run([
      // (dates written twice, "d;d": a lone ISO date in a CSV cell is turned into a date cell by the sheet reader)
      // one New Year, two rows with dates: Dec 31, 2024 + Jan 1, 2025 = the New Year's of 2024, once
      "Ames,New Year's Eve,2024,,,IR-South,2024-12-31;2024-12-31", "Ames,New Year's Day,2025,,,IR-South,2025-01-01;2025-01-01",
      // two different New Years: Jan 1, 2024 (dated) and "New Year's Day 2023" without a date = Jan 1, 2023
      "Boyd,New Year's Day,2024,,,IR-South,2024-01-01;2024-01-01", "Boyd,New Year's Day,2023,,,IR-South,",
      // the Eve without a date is Dec 31 of its year
      "Cole,New Year's Eve,2023,,,IR-South,",
      // plain "New Year's 2021" without a date is Jan 1, 2021, as it always was — not the same New Year as his dated Jan 1, 2022
      "Dunn,New Year's,2021,,,IR-South,", "Dunn,New Year's,2022,,,IR-South,2022-01-01;2022-01-01",
      // Jan 1, 2022 and Dec 31, 2022 are a year apart
      "Gray,New Year's Day,2022,,,IR-North,", "Gray,New Year's Eve,2022,,,IR-North,",
      // the practice's "NY 2028" is Jan 1, 2028; NYD likewise
      'Hale,NY,2028,,,IR-North,', 'Hale,NYD,2026,,,IR-North,',
    ]);
    out.rows = S.holidays.map(h => `${h.physId}|${h.name}|${h.year}|${h.date}`).sort();
    out.blocks = {}; [1, 2, 3, 4, 7, 8].forEach(p => { out.blocks[p] = _holBlockCount(p, 'all', null); });
    out.boydYears = [2022, 2023].map(y => _holBlockCount(2, 'IR-South', y));
    // the same sheet again: everything is already recorded
    out.again = (await run(["Boyd,New Year's Day,2023,,,IR-South,", "Gray,New Year's Day,2022,,,IR-North,", "Gray,New Year's Eve,2022,,,IR-North,"])).map(x => x.split('|').pop());
    out.rowsAfter = S.holidays.length;
    // the year × holiday grid keeps its own convention: a row's New Year's cell ends the row's year, dated or not
    out.grid = await run(['2022,Ames,Cole (1/1/23)', '2023,Boyd,Dunn'], "Year,Thanksgiving,New Year's Day");
    out.eve = typeof _holNYNameIsEve !== 'function' ? null
      : ["New Year's Eve", 'NYE', 'NY Eve', 'New Years Eve 2026', "New Year's Day", 'NY', 'NYD', 'NY 2028', "New Year's", 'New Years'].map(n => _holNYNameIsEve(n));
    return out;
  }, { BUILD });
  expect(r.parsed).toEqual([
    "Ames|New Year's|2024|2024-12-31|ok",
    "Ames|New Year's|2024|2025-01-01|exists",                                  // the same New Year: counted once
    "Boyd|New Year's|2023|2024-01-01|ok",
    "Boyd|New Year's|2022|2022-12-31,2023-01-01,2023-01-02|ok",                // was: Dec 30, 2023 – Jan 1, 2024 under 2023, "already recorded"
    "Cole|New Year's|2023|2023-12-30,2023-12-31,2024-01-01|ok",
    "Dunn|New Year's|2020|2020-12-31,2021-01-01,2021-01-02,2021-01-03|ok",     // Jan 1, 2021: the New Year's of 2020 …
    "Dunn|New Year's|2021|2022-01-01|ok",                                      // … and Jan 1, 2022 is another one (was "already recorded")
    "Gray|New Year's|2021|2021-12-31,2022-01-01,2022-01-02|ok",                // Jan 1, 2022: the New Year's of 2021
    "Gray|New Year's|2022|2022-12-31,2023-01-01,2023-01-02|ok",                // Dec 31, 2022: the New Year's of 2022 (was swallowed)
    "Hale|New Year's|2027|2027-12-31,2028-01-01,2028-01-02|ok",                // "NY 2028" = Jan 1, 2028 = the New Year's of 2027
    "Hale|New Year's|2025|2025-12-31,2026-01-01,2026-01-03,2026-01-04|ok",     // NYD 2026 = Thu Jan 1, 2026 (Fri Jan 2 is a gap day)
  ]);
  expect(r.blocks).toEqual({ 1: 1, 2: 2, 3: 1, 4: 2, 7: 2, 8: 2 });            // Boyd, Dunn and Gray keep both holiday calls (were 1 each)
  expect(r.boydYears).toEqual([1, 1]);
  expect(r.again).toEqual(['exists', 'exists', 'exists']);
  expect(r.rowsAfter).toBe(r.rows.length);
  expect(r.grid.filter(x => /New Year/.test(x))).toEqual([
    "Cole|New Year's|2022|2023-01-01|ok",
    "Dunn|New Year's|2023|2023-12-30,2023-12-31,2024-01-01|ok",
  ]);
  expect(r.eve).toEqual([true, true, true, true, false, false, false, false, false, false]);
});
