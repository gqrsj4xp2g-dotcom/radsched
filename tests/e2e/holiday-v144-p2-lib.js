// Test library for the rs-v144 package 2 specs (holiday-v144-p2-*.spec.js). Not a spec.
// Two synthetic practices shaped like the live one of 2026-11-30 (ids only), taken from the rs-v140 audit rigs:
//   buildLive — the live holiday definitions and IR holiday rows (the two collisions of this season included);
//   a3Build   — the six 2027 call holidays as rs-v140 defines them, with a DR pool for Holiday Call Needs.
// Every function below runs IN THE PAGE (passed as source, rebuilt with new Function before the first await).
const { openApp, launchSyntheticUser } = require('./helpers');

// The live definitions (2026 + 2027) and IR holiday rows, as embedded in holiday-weekends.spec.js, plus the
// "New Year's" 2027 definition the official import created at 22:35 and the state after the owner's sequence.
const DEFS = [
  { id: 97895, name: 'Christmas Day', year: 2026, dates: ['2026-12-25', '2026-12-26', '2026-12-27'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 97890, name: 'Independence Day', year: 2026, dates: ['2026-07-03', '2026-07-04', '2026-07-05'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 97891, name: 'Labor Day', year: 2026, dates: ['2026-09-05', '2026-09-06', '2026-09-07'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 97888, name: 'Memorial Day', year: 2026, dates: ['2026-05-23', '2026-05-24', '2026-05-25'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 97885, name: "New Year's Day", year: 2026, dates: ['2026-01-01'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 98634, name: "New Year's Eve", year: 2026, dates: ['2026-12-31'], notes: 'Practice holiday', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 97894, name: 'Thanksgiving', year: 2026, dates: ['2026-11-26'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 100337, name: 'Christmas Day', year: 2027, dates: ['2027-12-24', '2027-12-25', '2027-12-26'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 100332, name: 'Independence Day', year: 2027, dates: ['2027-07-03', '2027-07-04', '2027-07-05'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 100333, name: 'Labor Day', year: 2027, dates: ['2027-09-04', '2027-09-05', '2027-09-06'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 100330, name: 'Memorial Day', year: 2027, dates: ['2027-05-29', '2027-05-30', '2027-05-31'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 100327, name: "New Year's Day", year: 2027, dates: ['2027-01-01', '2027-01-02', '2027-01-03'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 100338, name: 'NY', year: 2027, dates: ['2026-12-31'], notes: '', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1, Riverview: 1 } },
  { id: 100336, name: 'Thanksgiving', year: 2027, dates: ['2027-11-25'], notes: 'Official', drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
  { id: 106415, name: "New Year's", year: 2027, dates: ['2027-12-31', '2028-01-01', '2028-01-02'], notes: 'Official', drSlots: 1, irSlotsByGroup: { North: 1, South: 1 } },
];
const ROWS = [
  { id: 100396, year: 2026, name: 'Thanksgiving', date: '2026-11-26', physId: 26388, group: 'IR-North', notes: 'Auto-lottery (weighted)' },
  { id: 100325, year: 2026, name: 'Thanksgiving', date: '2026-11-26', physId: 203, group: 'IR-South', notes: 'Imported history — long weekend th-m' },
  { id: 17887, year: 2026, name: 'Christmas', date: '2026-12-24', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 100399, year: 2026, name: 'Christmas Day', date: '2026-12-25', physId: 206, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 17888, year: 2026, name: 'Christmas', date: '2026-12-25', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 17889, year: 2026, name: 'Christmas', date: '2026-12-26', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 100400, year: 2026, name: 'Christmas Day', date: '2026-12-26', physId: 206, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 100401, year: 2026, name: 'Christmas Day', date: '2026-12-27', physId: 206, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 17890, year: 2026, name: 'Christmas', date: '2026-12-27', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 100393, year: 2026, name: "New Year's Eve", date: '2026-12-31', physId: 26392, group: 'IR-North', notes: 'Auto-lottery (weighted)' },
  { id: 100405, year: 2026, name: "New Year's Eve", date: '2026-12-31', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106055, year: 2027, name: 'NY', date: '2026-12-31', physId: 203, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106051, year: 2027, name: "New Year's Day", date: '2027-01-01', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106052, year: 2027, name: "New Year's Day", date: '2027-01-02', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106053, year: 2027, name: "New Year's Day", date: '2027-01-03', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106047, year: 2027, name: 'Memorial Day', date: '2027-05-29', physId: 200, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106048, year: 2027, name: 'Memorial Day', date: '2027-05-30', physId: 200, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106049, year: 2027, name: 'Memorial Day', date: '2027-05-31', physId: 200, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106039, year: 2027, name: 'Independence Day', date: '2027-07-03', physId: 206, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106040, year: 2027, name: 'Independence Day', date: '2027-07-04', physId: 206, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106041, year: 2027, name: 'Independence Day', date: '2027-07-05', physId: 206, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106043, year: 2027, name: 'Labor Day', date: '2027-09-04', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106044, year: 2027, name: 'Labor Day', date: '2027-09-05', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106045, year: 2027, name: 'Labor Day', date: '2027-09-06', physId: 205, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106058, year: 2027, name: 'Thanksgiving', date: '2027-11-25', physId: 103840, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106035, year: 2027, name: 'Christmas Day', date: '2027-12-24', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106036, year: 2027, name: 'Christmas Day', date: '2027-12-25', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106037, year: 2027, name: 'Christmas Day', date: '2027-12-26', physId: 201, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106416, year: 2027, name: "New Year's", date: '2027-12-31', physId: 203, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106417, year: 2027, name: "New Year's", date: '2028-01-01', physId: 203, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
  { id: 106418, year: 2027, name: "New Year's", date: '2028-01-02', physId: 203, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
];

// ── in the page ──
// o.tg: 'thu' (live: Thanksgiving 2027 = Thu only) | 'block' (Thu + Sat–Sun)
// o.tgHolder: physId | null (live now: null)        o.maxD / o.maxW: Settings yearly maximum (0 = none)
// o.defs / o.rows: replace the definitions / rows   o.sync: run the load-time holiday re-sync (default true)
// o.north: [[name, year, physId]] extra IR-North holders (every date of the definition)
function buildLive(o, DEFS, ROWS) {
  o = o || {};
  const clone = x => JSON.parse(JSON.stringify(x));
  _isRestoring = true;
  const base = { first: 'T', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [] };
  S.irGroups = (o.groups || ['North', 'South', 'Western']).slice();
  const site = (name, irGroup) => ({ name, irGroup, irAnchors: [], irFillins: [] });
  S.sites = [site('CHN', 'North'), site('CHE', 'North'), site('Riverview', 'North'), site('CHS', 'South'), site('STFS', 'South'), site('Fran-Western', 'Western'), site('At Home / Remote', '')];
  const ir = (id, g, fte, prim, extra) => Object.assign({}, base, { id, last: g[0] + id, role: 'IR', drFte: 0, irFte: fte, irGroup: g, irSitePrim: prim || '', shiftElig: { s1: true, wknd: false } }, extra || {});
  S.physicians = [
    ir(26386, 'North', 0.75, 'Riverview', { startDate: '2024-07-08' }), ir(26388, 'North', 1, 'CHN'), ir(26389, 'North', 1, 'CHN'), ir(26391, 'North', 1, 'CHE', { startDate: '2024-04-01' }), ir(26392, 'North', 0.5, 'CHN'),
    ir(106061, 'North', 1, ''), ir(106062, 'North', 1, ''), ir(106404, 'North', 1, ''), ir(106405, 'North', 1, ''),
    ir(200, 'South', 1, 'CHS', { startDate: '2025-07-05' }), ir(201, 'South', 1, 'CHS', { startDate: '2025-07-04' }), ir(203, 'South', 1, 'STFS'), ir(205, 'South', 1, 'STFS'),
    ir(206, 'South', 0.5, 'CHS', { role: 'MIXED', drFte: 0.5 }), ir(207, 'South', 0.5, 'STFS', { role: 'MIXED', drFte: 0.5 }), ir(26500, 'South', 0.2, 'CHS', { startDate: '2024-12-01' }),
    ir(103840, 'South', 1, '', { startDate: '2027-05-01' }),
  ].concat([[301, 'D301'], [302, 'D302'], [303, 'D303'], [304, 'D304']].map(([id, last]) => Object.assign({}, base, { id, last, role: 'DR', drFte: 1, irFte: 0, shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } })));
  if (o.phys) o.phys(S.physicians);
  S.irShiftSlots = {}; S.irShiftSlotLabels = {};
  [['CHN', 2], ['CHE', 1], ['Riverview', 1], ['CHS', 2], ['STFS', 2]].forEach(([s, n]) => { for (let d = 1; d <= 5; d++) S.irShiftSlots[`${s}|${d}|1st`] = n; });
  S.irCalls = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.natLangRules = [];
  S.tumorBoards = []; S.clinics = []; S.openShifts = []; S.holNeeds = { '': { day: 4, swing: 4 }, Neuroradiology: { day: 1, swing: 1 } }; S.wkndNeeds = {};
  S.holidayDefs = clone(o.defs || DEFS);
  S.holidays = clone(o.rows || ROWS);
  const tg = S.holidayDefs.find(d => d.name === 'Thanksgiving' && d.year === 2027);
  if (tg) tg.dates = (o.tg === 'block') ? ['2027-11-25', '2027-11-27', '2027-11-28'] : ['2027-11-25'];
  S.holidays = S.holidays.filter(h => !(h.name === 'Thanksgiving' && h.year === 2027));
  let hid = 990000;
  if (o.tgHolder && tg) tg.dates.forEach(date => S.holidays.push({ id: hid++, year: 2027, name: 'Thanksgiving', date, physId: o.tgHolder, group: 'IR-South', notes: 'Auto-lottery (weighted)' }));
  (o.north || []).forEach(([name, year, physId]) => { const d = S.holidayDefs.find(x => x.name === name && x.year === year);
    if (d) d.dates.forEach(date => S.holidays.push({ id: hid++, year, name, date, physId, group: 'IR-North', notes: 'Auto-lottery (weighted)' })); });
  const m = o.maxD || 0, w = o.maxW || 0;
  S.cfg = Object.assign({}, S.cfg, { holidayBlockGap: 3, irDailyMaxYr: m, irWkndMaxYr: w, irDailyMax: m, irMax: m, irWkndMax: w });
  S.nextId = Math.max(S.nextId || 0, 1200000);
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
  if (o.sync !== false) { _resyncAllHolidaysCore(); if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches(); }
}

// Preview the IR Call Builder. period: 'year' | 'H1' | 'H2' | 'month'.
async function iraa(year, period, ym, typ, grp) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  nav('ir-auto', document.querySelector('.snav-item[data-pg="ir-auto"]'));
  const yr = document.getElementById('ira-yr');
  if (![...yr.options].some(o => o.value === String(year))) { const o = document.createElement('option'); o.value = String(year); o.textContent = String(year); yr.appendChild(o); }
  yr.value = String(year);
  document.getElementById('ira-period').value = period; _iraTogglePeriodInputs();
  if (ym) document.getElementById('ira-mo').value = ym;
  document.getElementById('ira-type').value = typ || 'both';
  const gs = document.getElementById('ira-grp');
  if (grp && grp !== 'both' && ![...gs.options].some(o => o.value === grp)) { const o = document.createElement('option'); o.value = grp; o.textContent = grp; gs.appendChild(o); }
  gs.value = grp || 'both';
  { const r0 = _isRestoring; _isRestoring = true; S.iraPreview = []; _isRestoring = r0; }
  previewIRAA();
  await wait(120);
  for (let i = 0; i < 2400 && (document.getElementById('iraa-progress') || previewIRAA._deferred); i++) await wait(50);
  await wait(60);
  return (S.iraPreview || []).map(a => ({ physId: a.physId, date: a.date, callType: a.callType, irGroup: a.irGroup, cover: !!a._cover }));
}
async function iraaApply() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const c = window.confirm, a = window.alert; window.confirm = () => true; window.alert = () => {};
  const n0 = S.irCalls.length;
  applyIRAA(); await wait(150);
  window.confirm = c; window.alert = a;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
  return S.irCalls.length - n0;
}
// What a load / an update from another device does (the holiday re-sync runs inside it).
function reload() {
  const clone = x => JSON.parse(JSON.stringify(x));
  const KEYS = ['holidayDefs', 'holidays', 'irCalls', 'irShifts', 'drShifts', 'weekendCalls'];
  const snap = () => JSON.stringify(KEYS.map(k => S[k]).concat([S.nextId]));
  const d = {}; _PERSISTED_KEYS.forEach(k => { if (S[k.key] !== undefined) d[k.key] = clone(S[k.key]); });
  S._lastLocalChange = 0; S._lastSaved = new Date(); d.savedAt = new Date(Date.now() + 60000).toISOString();
  const q0 = _dirtySeq, s0 = snap(), a0 = (S.auditLog || []).length; _applyRemoteData(d);
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
  return { saves: _dirtySeq - q0, same: snap() === s0, audit: (S.auditLog || []).length - a0 };
}

// Who is on call each day of a range, per group (as the IR calendar draws it: a weekend record on Fri–Mon).
function whoOn(from, to) {
  const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const add = (s, n) => new Date(D(s).getTime() + n * 864e5).toISOString().slice(0, 10);
  const out = {};
  for (let d = from; d <= to; d = add(d, 1)) {
    out[d] = {};
    (S.irGroups || []).forEach(g => {
      const l = (S.irCalls || []).filter(c => c.irGroup === g && (c.callType === 'daily' ? c.date === d : (d >= c.date && d <= add(c.date, 3))))
        .map(c => `${c.physId}:${c.callType === 'weekend' ? 'wk' + c.date.slice(5) : 'daily'}${/\(Holiday\)/.test(c.notes || '') ? ':HOL' : ''}`);
      if (l.length || (S.physicians || []).some(p => p.irGroup === g)) out[d][g] = l;
    });
  }
  return out;
}


// Runs in the page.
function a3Build(o) {
  o = o || {};
  _isRestoring = true;
  const base = { first: 'T', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [],
    callDayRules: [], siteSeqRules: [], allowedSites: [], seqRules: null, drHomePctPref: null };
  S.irGroups = ['North', 'South', 'Western'];
  S.sites = [
    { name: 'CHN', irGroup: 'North', irAnchors: [], irFillins: [] }, { name: 'CHE', irGroup: 'North', irAnchors: [], irFillins: [] },
    { name: 'Riverview', irGroup: 'North', irAnchors: [], irFillins: [] }, { name: 'CHS', irGroup: 'South', irAnchors: [], irFillins: [] },
    { name: 'STFS', irGroup: 'South', irAnchors: [], irFillins: [] }, { name: 'Fran-Western', irGroup: 'Western', irAnchors: [], irFillins: [] },
    { name: 'At Home / Remote', irGroup: null, irAnchors: [], irFillins: [] }];
  const HOSP = ['CHN', 'CHE', 'Riverview', 'CHS', 'STFS'];
  const IR = (id, g, fte, extra) => Object.assign({}, base, { id, last: 'I' + id, role: 'IR', drFte: 0, irFte: fte, irGroup: g, irSubs: ['IR General'],
    shiftElig: { s1: true, s2: false, s3: false, home: false, wknd: false } }, extra || {});
  const MIX = (id, g, site) => Object.assign({}, base, { id, last: 'M' + id, role: 'MIXED', drFte: 0.5, irFte: 0.5, irGroup: g, irSitePrim: site, drSite: site,
    irSubs: ['IR General'], allowedSites: HOSP.concat(['At Home / Remote']), shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } });
  const DR = (id, extra) => Object.assign({}, base, { id, last: 'D' + id, role: 'DR', drFte: 1, irFte: 0, drSite: HOSP[id % HOSP.length],
    allowedSites: HOSP.concat(['At Home / Remote']), shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } }, extra || {});
  const drs = [];
  const nDr = o.nDr == null ? 16 : o.nDr;
  for (let i = 0; i < nDr; i++) drs.push(DR(301 + i, i < 3 ? { drSubs: ['Neuroradiology'] } : {}));
  S.physicians = [
    IR(26386, 'North', 0.75, { startDate: '2024-07-08', irSitePrim: 'Riverview' }), IR(26388, 'North', 1, { irSitePrim: 'CHN' }), IR(26389, 'North', 1, { irSitePrim: 'CHN' }),
    IR(26391, 'North', 1, { startDate: '2024-04-01', irSitePrim: 'CHE' }), IR(26392, 'North', 0.5, { irSitePrim: 'CHN' }),
    IR(106061, 'North', 1), IR(106062, 'North', 1), IR(106404, 'North', 1), IR(106405, 'North', 1),
    IR(200, 'South', 1, { startDate: '2025-07-05', irSitePrim: 'CHS' }), IR(201, 'South', 1, { startDate: '2025-07-04', irSitePrim: 'CHS' }),
    IR(203, 'South', 1, { irSitePrim: 'STFS' }), IR(205, 'South', 1, { irSitePrim: 'STFS' }),
    MIX(206, 'South', 'CHS'), MIX(207, 'South', 'STFS'), IR(26500, 'South', 0.2, { startDate: '2024-12-01', irSitePrim: 'CHS' }),
    IR(103840, 'South', 1, { startDate: '2027-05-01' }),
  ].concat(drs).concat(o.extraPhys || []);
  S.drSubs = ['Neuroradiology', 'Body MRI'];
  S.holNeeds = o.holNeeds === undefined ? { '': { day: 4, swing: 4 }, 'Neuroradiology': { day: 1, swing: 1 } } : o.holNeeds;
  S.wkndNeeds = o.wkndNeeds === undefined ? { '': { day: 1, swing: 1 } } : o.wkndNeeds;
  S.siteSlots = {}; HOSP.forEach(s => { for (let w = 1; w <= 5; w++) S.siteSlots[`${s}|${w}|1st`] = 1; });
  S.irCalls = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.holidays = []; S.natLangRules = [];
  S.tumorBoards = []; S.clinics = []; S.openShifts = []; S.auditLog = [];
  S.cfg = Object.assign({}, S.cfg, { holidayBlockGap: 3, irDailyMaxYr: 0, irWkndMaxYr: 0, irDailyMax: 0, irMax: 0, irWkndMax: 0, wdMax: 20, wkMax: 4 });
  // The six call holidays of 2027 as rs-v140 creates them, with the live slot counts (North 1, South 1; DR follows holNeeds).
  let id = 500;
  const slots = () => ({ drSlots: 1, irNorthSlots: 1, irSouthSlots: 1, irSlotsByGroup: { North: 1, South: 1 } });
  S.holidayDefs = officialUSHolidays(2027).map(h => Object.assign({ id: id++, name: h.name, year: 2027, dates: h.dates.slice(), notes: 'Official' }, slots()));
  if (o.withOldNY !== false) {
    // 2026's New Year's as the live practice holds it: still filed under 2027 (the align tool has not been run).
    S.holidayDefs.push(Object.assign({ id: id++, name: "New Year's Day", year: 2027, dates: ['2027-01-01', '2027-01-02', '2027-01-03'], notes: 'Official' }, slots()));
  }
  S.nextId = 400000;
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
}

// Runs in the page: adds a holder for every date of a definition (one row per date), as the lottery does.
function a3Hold(defName, year, physId, group, extra) {
  const d = S.holidayDefs.find(x => x.name === defName && x.year === year);
  _isRestoring = true;
  d.dates.forEach(date => S.holidays.push(Object.assign({ id: S.nextId++, name: d.name, year: d.year, date, physId, group, sub: '', wshift: group === 'DR' ? 'day' : undefined,
    notes: 'Auto-lottery (weighted)' }, extra || {})));
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
}


// Assign a holiday on Holiday Call → Assignments → Assign, one date after the other (the form's own function).
async function assignHol(pid, name, year, grp, dates) {
  const wait = ms => new Promise(res => setTimeout(res, ms));
  nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(30);
  holTab('assignments', document.querySelectorAll('#hol-tabs .tab')[1]); await wait(20);
  const sel = document.getElementById('hol-phys');
  if (![...sel.options].some(o => o.value === String(pid))) { const o = document.createElement('option'); o.value = String(pid); o.textContent = String(pid); sel.appendChild(o); }
  for (const d of dates) {
    sel.value = String(pid); document.getElementById('hol-yr').value = String(year); document.getElementById('hol-date').value = d;
    document.getElementById('hol-grp').value = grp; document.getElementById('hol-name').value = name;
    addHoliday(); await wait(20);
  }
}

const SRC = { buildLive: buildLive.toString(), iraa: iraa.toString(), iraaApply: iraaApply.toString(), reload: reload.toString(), whoOn: whoOn.toString(),
  a3Build: a3Build.toString(), a3Hold: a3Hold.toString(), assignHol: assignHol.toString() };
// One holder per 2027 holiday for IR North (the live data has none).
const NORTH = [["New Year's Day", 2027, 26388], ['Memorial Day', 2027, 26389], ['Independence Day', 2027, 26391], ['Labor Day', 2027, 106061], ['Thanksgiving', 2027, 106062], ['Christmas Day', 2027, 106404], ["New Year's", 2027, 106405]];

async function boot(page, today) {
  const t = today || [2026, 10, 30];
  await page.clock.setFixedTime(new Date(t[0], t[1], t[2], 12));
  await openApp(page, '/index.html?e2e=v142p2');
  await launchSyntheticUser(page, 'superuser');
}

module.exports = { DEFS, ROWS, NORTH, SRC, boot };
