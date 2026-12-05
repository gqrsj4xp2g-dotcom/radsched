// rs-v144, package 1 — a holiday block is ONE unit on the Holiday Call page.
//
// Through rs-v141 a holiday was held date by date. The Assign form wrote the one date typed, editing a definition
// added dates to it and to nobody's assignment, ↔ Reassign and ✕ worked on one row — and the pill, the draw and
// "Bring existing holidays in line" all read such a pool as covered while nobody was on call for the rest (the
// weekend after Thanksgiving). Now whoever holds a holiday for a pool holds every date of its block, every
// operation keeps it so (a single-date change is asked for explicitly), and every check tells a partial hold
// from a full one.
//
// Audit ids: A1-1, F01, F16 (= A1-14), F17, A1-7, A1-9 (the question when adding), A1-8.
// Every test here fails on rs-v141.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');
const { bootA1, defY, rowsY, XM26, XM27, TG27 } = require('./holiday-v144-a1-lib');

// Runs in the page: window.P1 — a small synthetic practice shaped like the live one (ids only) and the
// operations, each through the app's own function the way its button calls it.
function p1Install() {
  const clone = x => JSON.parse(JSON.stringify(x));
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const P = (window.P1 = { wait, asked: [], answer: null, toasts: [], mails: [] });
  // dialogs: confirm answers true unless P.answer(msg) says otherwise; everything asked is logged
  window.confirm = m => { P.asked.push(String(m)); return P.answer ? !!P.answer(String(m)) : true; };
  window.alert = m => { P.asked.push('ALERT: ' + String(m)); };
  P.scope = 'block';   // what the admin picks in the ✕ dialog: 'block' | 'one'
  P.rsConfirm0 = _rsConfirm;
  _rsConfirm = async o => {
    P.asked.push('DIALOG: ' + String((o && o.title) || '') + ' | ' + String((o && o.bodyHtml) || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (typeof _holScopePick !== 'undefined') _holScopePick = P.scope;
    return true;
  };
  const toast0 = _toast; _toast = (m, k) => { P.toasts.push(String(m)); try { toast0(m, k); } catch (_) {} };
  _notify = async (kind, o) => { P.mails.push({ kind, physId: o.physId, body: String(o.body) }); };

  // South: 1, 2, 3 · North: 11, 12, 13 · Western: nobody · DR: 300… (opts.dr, default 3)
  P.build = function (opts) {
    opts = opts || {};
    _isRestoring = true;
    const base = { first: 'T', degree: 'MD', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [],
      callDayRules: [], siteSeqRules: [], allowedSites: [], seqRules: null };
    S.irGroups = ['North', 'South', 'Western'];
    const site = (name, irGroup) => ({ name, irGroup, irAnchors: [], irFillins: [] });
    S.sites = [site('At Home / Remote', null), site('CHN', 'North'), site('CHE', 'North'), site('CHS', 'South'), site('STFS', 'South'), site('Fran-Western', 'Western')];
    const ir = (id, grp, prim) => Object.assign({}, base, { id, last: (grp === 'North' ? 'N' : 'S') + id, role: 'IR', drFte: 0, irFte: 1, irGroup: grp, irSitePrim: prim, shiftElig: { s1: true, wknd: false } });
    const drs = [];
    for (let i = 0; i < (opts.dr == null ? 3 : opts.dr); i++) drs.push(Object.assign({}, base, { id: 300 + i, last: 'D' + (300 + i), role: 'DR', drFte: 1, irFte: 0, irGroup: null,
      shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true } }));
    S.physicians = [ir(1, 'South', 'CHS'), ir(2, 'South', 'CHS'), ir(3, 'South', 'STFS'), ir(11, 'North', 'CHN'), ir(12, 'North', 'CHN'), ir(13, 'North', 'CHE')].concat(drs);
    S.irCalls = clone(opts.calls || []); S.irShifts = []; S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.natLangRules = [];
    S.tumorBoards = []; S.clinics = []; S.openShifts = []; S.wkndNeeds = {};
    S.holNeeds = opts.needs || {};
    S.holidayDefs = clone(opts.defs || []);
    S.holidays = clone(opts.rows || []);
    S.cfg = Object.assign({}, S.cfg, { holidayBlockGap: 3, irDailyMaxYr: 0, irWkndMaxYr: 0, irDailyMax: 0, irMax: 0, irWkndMax: 0 });
    S.auditLog = [];
    S.nextId = 300000;
    _isRestoring = false;
    if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
    if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches();
    if (typeof _repopulateIRGroupSelects === 'function') _repopulateIRGroupSelects();
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0;
    P.asked.length = 0; P.toasts.length = 0; P.mails.length = 0; P.answer = null; P.scope = 'block';
  };
  const KEYS = ['holidayDefs', 'holidays', 'irCalls', 'irShifts', 'drShifts', 'weekendCalls'];
  P.snap = () => JSON.stringify(KEYS.map(k => S[k]));
  // the clock is fixed in these tests: a new user gesture is ≥ 500 ms after the last one
  P.gesture = () => { _undoLastSnapAt = 0; };
  // what a load / an update from another device does (the holiday re-sync runs inside _applyRemoteData)
  P.load = async function (mutate) {
    await window.__rsMockSupabase.__flushFixtureEdits();
    const d = {}; _PERSISTED_KEYS.forEach(k => { if (S[k.key] !== undefined) d[k.key] = clone(S[k.key]); });
    if (mutate) mutate(d);

    const q0 = _dirtySeq, s0 = P.snap(); window.__rsMockSupabase.__deliverRevision(d);
    return { saves: _dirtySeq - q0, same: P.snap() === s0 };
  };
  P.nav = async tab => { nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(20); if (tab) holTab(tab); await wait(10); };
  P.assign = function (pid, date, grp, name, yr) {
    P.gesture(); _populateHolPhysSel();
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('hol-phys', String(pid)); set('hol-date', date); set('hol-grp', grp); set('hol-name', name); set('hol-yr', String(yr || '')); set('hol-notes', '');
    set('hol-wshift', 'day'); set('hol-sub', '');
    const n0 = S.holidays.length; addHoliday(); return S.holidays.length - n0;
  };
  // ↔ on a row: pick the physician, pick the scope the way the dialog's radio buttons do, Save
  P.reassign = function (id, physId, scope) {
    P.gesture(); reassignHoliday(id);
    const s = document.getElementById('hol-reassign-sel'); s.value = String(physId);
    if (s.value !== String(physId)) throw new Error('reassign: physician not offered');
    if (scope && scope !== 'block') { const r = document.querySelector(`#link-modal-body input[name="hol-scope"][value="${scope}"]`); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } }
    const offered = [...document.querySelectorAll('#link-modal-body input[name="hol-scope"]')].map(x => x.value + (x.checked ? '*' : ''));
    doReassignHoliday(id);
    return offered;
  };
  P.del = async function (id, scope) { P.gesture(); P.scope = scope || 'block'; await deleteHoliday(id); await wait(10); P.scope = 'block'; };
  // Define Holidays → ✏ Edit → add / remove dates → Save
  P.editDef = function (id, ch) {
    P.gesture(); editHolDef(id);
    (ch.remove || []).forEach(d => holdefRemoveDate(d));
    (ch.add || []).forEach(d => { document.getElementById('holdef-add-date').value = d; holdefAddDate(); });
    submitHolDef();
  };
  P.draw = function (year, grp) {
    document.getElementById('haa-year').value = String(year); document.getElementById('haa-grp').value = grp || 'all'; document.getElementById('haa-mode').value = 'weighted';
    previewHolRandom();
    return { n: _holRandomPreview.length, box: document.getElementById('haa-box').textContent.replace(/\s+/g, ' ').trim() };
  };
  P.pill = name => { const c = [...document.querySelectorAll('#holdef-list .card')].find(x => x.textContent.includes(name)); return c ? c.textContent.replace(/\s+/g, ' ').trim() : ''; };
  // who is on IR call, per date, for one group (what the IR calendar shows): a Fri–Mon date reads its weekend record
  P.onCall = function (dates, g) {
    const out = {};
    dates.forEach(d => {
      const w = parseDateLocal(d).getDay(), fri = w === 5 ? d : w === 6 ? addDays(d, -1) : w === 0 ? addDays(d, -2) : w === 1 ? addDays(d, -3) : null;
      const list = (S.irCalls || []).filter(c => c.irGroup === g && ((c.callType === 'daily' && c.date === d) || (c.callType === 'weekend' && fri && c.date === fri)))
        .map(c => `${c.physId}:${c.callType}:${/\(Holiday\)/.test(c.notes || '') ? 'HOLIDAY' : (c.notes || '')}`);
      out[d] = list.length ? list.join(' + ') : '—';
    });
    return out;
  };
  P.rows = grp => S.holidays.filter(h => !grp || h.group === grp).map(h => `${h.physId}:${h.date}`).sort();
  return true;
}
const INSTALL = `(${p1Install.toString()})()`;

const TG_THU = ['2027-11-25'];
const TG = ['2027-11-25', '2027-11-27', '2027-11-28'];                       // Thanksgiving 2027: Thu + its Sat–Sun
const XM = ['2027-12-24', '2027-12-25', '2027-12-26'];                       // Christmas 2027: Fri (observed) – Sun
const def = (id, name, dates, extra) => Object.assign({ id, name, year: 2027, dates, drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' }, extra || {});
const rowsFor = (base, name, dates, pid, grp, extra) => dates.map((d, i) => Object.assign({ id: base + i, name, year: 2027, date: d, physId: pid, group: grp, sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' }, extra || {}));
const WKND = { '2027-11-25': '1:daily:HOLIDAY', '2027-11-26': '1:weekend:HOLIDAY', '2027-11-27': '1:weekend:HOLIDAY', '2027-11-28': '1:weekend:HOLIDAY' };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 30, 12));                 // the day the owner reported it
  await openApp(page, '/index.html?e2e=holiday-v144-p1');
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(INSTALL);
});

// ── F01 / A1-1 ────────────────────────────────────────────────────────────────────────────────────────────
test('F01 / A1-1: Define Holidays → Edit adding the weekend to a held Thanksgiving gives its holders the added days, after a confirm that lists who gets which days; one Undo puts it all back', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows, calls }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows, calls });
    await P.nav('define'); await P.load();                                         // the holders' Thursday call is on the IR calendar
    const before = P.snap();
    // Cancel at the question: nothing is saved
    P.answer = m => !/whoever holds a holiday holds its whole block/.test(m);
    P.editDef(51, { add: ['2027-11-27', '2027-11-28'] });
    out.cancelled = { same: P.snap() === before, asked: P.asked.filter(m => /whole block/.test(m)).length };
    cancelHolDef(); P.answer = null; P.asked.length = 0;
    // OK
    P.editDef(51, { add: ['2027-11-27', '2027-11-28'] });
    out.confirm = P.asked.find(m => /whole block/.test(m)) || '';
    out.defDates = S.holidayDefs[0].dates.slice().sort();
    out.ir = P.rows('IR-South'); out.dr = P.rows('DR');
    out.south = P.onCall(['2027-11-25', '2027-11-26', '2027-11-27', '2027-11-28'], 'South');
    out.regular205 = S.irCalls.filter(c => c.physId === 2).length;            // the regular weekend call that sat on Fri Nov 26
    out.pill = P.pill('Thanksgiving');
    out.audit = (S.auditLog || []).filter(e => e.action === 'holiday.extend').map(e => e.detail.extended);
    // one Undo puts back the definition, the assignments and the calls; Redo brings the edit back
    const after = P.snap();
    undoLastEdit(); await P.wait(30);
    out.afterUndo = P.snap() === before;
    redoLastEdit(); await P.wait(30);
    out.afterRedo = P.snap() === after;
    out.reload = await P.load();                                                   // a reload changes nothing and saves nothing
    return out;
  }, {
    defs: [def(51, 'Thanksgiving', TG_THU)],
    rows: rowsFor(61, 'Thanksgiving', TG_THU, 1, 'IR-South').concat(rowsFor(65, 'Thanksgiving', TG_THU, 300, 'DR')),
    calls: [{ id: 900, physId: 2, date: '2027-11-26', callType: 'weekend', irGroup: 'South', site: 'CHS', notes: 'Auto' }],
  });
  expect(r.cancelled).toEqual({ same: true, asked: 1 });
  expect(r.confirm).toContain('"Thanksgiving" 2027 becomes Thu Nov 25 + Sat–Sun Nov 27–28, 2027');
  expect(r.confirm).toMatch(/IR South: S1, T holds it and gets the added days/);
  expect(r.confirm).toMatch(/DR: D300, T holds it and gets the added days/);
  expect(r.confirm).toMatch(/replaces S2, T's regular IR South weekend call of Fri Nov 26/);
  expect(r.defDates).toEqual(TG);
  expect(r.ir).toEqual(['1:2027-11-25', '1:2027-11-27', '1:2027-11-28']);     // rs-v141: ['1:2027-11-25']
  expect(r.dr).toEqual(['300:2027-11-25', '300:2027-11-27', '300:2027-11-28']);
  expect(r.south).toEqual(WKND);                                             // Thu daily + the Fri→Mon record, both the holder's
  expect(r.regular205).toBe(0);
  expect(r.pill).toContain('DR: 1/1'); expect(r.pill).toContain('IR South: 1/1'); expect(r.pill).not.toContain('partial');
  expect(r.audit).toEqual([[{ physId: 1, group: 'IR-South', dates: ['2027-11-27', '2027-11-28'] }, { physId: 300, group: 'DR', dates: ['2027-11-27', '2027-11-28'] }]]);
  expect(r.afterUndo).toBe(true);                                            // definition, assignments and calls as before, in one step
  expect(r.afterRedo).toBe(true);
  expect(r.reload).toEqual({ saves: 0, same: true });
});

test('F01: taking a date out of a held holiday removes the assignments on it (asked first) and keeps the IR call its holder still has a day on — no orphan rows, no orphan calls', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows });
    await P.nav('define'); await P.load();
    // Christmas 2027 Fri–Sun held by physician 1: take Sunday out
    P.editDef(52, { remove: ['2027-12-26'] });
    out.asked = P.asked.find(m => /taken out of/.test(m)) || '';
    out.rows = P.rows('IR-South');
    out.south = P.onCall(['2027-12-24', '2027-12-25'], 'South');            // the weekend record stays: Fri and Sat are still theirs
    out.reload = await P.load();
    // … then Thanksgiving's Thursday: its daily call and paired shift go with the assignment
    P.asked.length = 0;
    P.editDef(51, { remove: ['2027-11-25'] });
    out.rowsTg = S.holidays.filter(h => h.name === 'Thanksgiving').map(h => h.date).sort();
    out.thu = P.onCall(['2027-11-25', '2027-11-27'], 'South');
    out.thuShift = S.irShifts.filter(s => s.date === '2027-11-25').length;
    out.orphans = S.holidays.filter(h => !S.holidayDefs.some(d => d.name === h.name && d.year === h.year && d.dates.includes(h.date))).length;
    out.reload2 = await P.load();
    // "keep them" stays possible, asked for explicitly: Cancel at the first question, OK at the second
    P.build({ defs, rows }); await P.nav('define'); await P.load();
    let n = 0; P.answer = m => /taken out of/.test(m) ? false : true;
    P.editDef(52, { remove: ['2027-12-26'] });
    out.keep = { asked2: P.asked.filter(m => /KEEP/.test(m)).length, rows: P.rows('IR-South').filter(x => /2027-12/.test(x)), toast: P.toasts.join(' | ') };
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG), def(52, 'Christmas Day', XM)], rows: rowsFor(61, 'Thanksgiving', TG, 1, 'IR-South').concat(rowsFor(71, 'Christmas Day', XM, 1, 'IR-South')) });
  expect(r.asked).toMatch(/Sun Dec 26, 2027 is taken out of "Christmas Day"/);
  expect(r.asked).toMatch(/IR South: S1, T — Sun Dec 26, 2027/);
  expect(r.rows.filter(x => /2027-12/.test(x))).toEqual(['1:2027-12-24', '1:2027-12-25']);   // rs-v141: the Sunday row stayed behind
  expect(r.south).toEqual({ '2027-12-24': '1:weekend:HOLIDAY', '2027-12-25': '1:weekend:HOLIDAY' });
  expect(r.reload).toEqual({ saves: 0, same: true });
  expect(r.rowsTg).toEqual(['2027-11-27', '2027-11-28']);
  expect(r.thu).toEqual({ '2027-11-25': '—', '2027-11-27': '1:weekend:HOLIDAY' });
  expect(r.thuShift).toBe(0);
  expect(r.orphans).toBe(0);
  expect(r.reload2).toEqual({ saves: 0, same: true });
  expect(r.keep.asked2).toBe(1);
  expect(r.keep.rows).toEqual(['1:2027-12-24', '1:2027-12-25', '1:2027-12-26']);
  expect(r.keep.toast).toMatch(/still counts toward its slots/);
});

// ── A1-1: every check tells a partial hold from a full one ───────────────────────────────────────────────
test('A1-1: a holder of only part of a block is shown as partial on the pill, the draw and the sanity check; "Fix now" gives them the days they lack that are dated today or later, and a history record is never extended', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows });
    await P.nav('define'); await P.load();
    // the one shared question (rs-v144): which dates of this definition does this holder of this pool lack?
    const miss = (pid, pool) => typeof _holBlockMissing === 'function' ? _holBlockMissing(S.holidayDefs[0], pid, pool) : null;
    out.missing = { s1: miss(1, 'IR-South'), n11: miss(11, 'IR-North'), d300: miss(300, 'DR') };
    out.pill = P.pill('Thanksgiving');
    out.flag = document.getElementById('holalign-flag').textContent.replace(/\s+/g, ' ').trim();
    const q = _dirtySeq, u = _undoStack.length, s0 = P.snap();
    const plan = _holAlignPlan();
    out.plan = { changes: plan.changes, weekend: plan.weekend.length, partial: (plan.partial || []).map(it => ({ name: it.name, year: it.year, holders: it.holders.map(x => ({ physId: x.physId, group: x.group, dates: x.dates })) })) };
    await P.nav('autoassign');
    out.draw = P.draw(2027, 'all');
    out.sanity = (() => { const c = (typeof _SANITY_CHECKS !== 'undefined' ? _SANITY_CHECKS : []).find(x => x.id === 'holiday-weekends'); const v = c ? c.fn() : null; return v ? { status: v.status, detail: v.detail } : null; })();
    out.readOnly = { saves: _dirtySeq - q, undo: _undoStack.length - u, same: P.snap() === s0 };   // pill, plan, draw and check write nothing
    // Fix now
    P.asked.length = 0; P.gesture();
    await holAlignQuick(); await P.wait(30);
    out.confirm = P.asked.find(m => /Bring \d+ holiday/.test(m)) || '';
    out.ir = P.rows('IR-South'); out.north = P.rows('IR-North'); out.dr = P.rows('DR');
    out.south = P.onCall(['2027-11-25', '2027-11-26', '2027-11-28'], 'South');
    await P.nav('define');
    out.pillAfter = P.pill('Thanksgiving');
    out.planAfter = _holAlignPlan().changes;
    out.reload = await P.load();
    return out;
  }, {
    defs: [def(51, 'Thanksgiving', TG)],
    // IR South: 1 holds Thursday only · IR North: a history record of Thursday · DR: 300 holds the weekend only
    rows: rowsFor(61, 'Thanksgiving', TG_THU, 1, 'IR-South')
      .concat(rowsFor(63, 'Thanksgiving', TG_THU, 11, 'IR-North', { notes: 'Imported history — Thursday' }))
      .concat(rowsFor(65, 'Thanksgiving', ['2027-11-27', '2027-11-28'], 300, 'DR')),
  });
  // rs-v141: "DR: 1/1 · IR North: 1/1 · IR South: 1/1", all green, and nothing anywhere said otherwise
  expect(r.pill).toMatch(/DR: 0\/1 \+ 1 partial — D300, T lacks Thu Nov 25/);
  expect(r.pill).toMatch(/IR South: 0\/1 \+ 1 partial — S1, T lacks Sat–Sun Nov 27–28/);
  expect(r.pill).toMatch(/IR North: 1\/1(?! \+)/);                            // a history record is a record, never "partial"
  expect(r.missing).toEqual({ s1: ['2027-11-27', '2027-11-28'], n11: ['2027-11-27', '2027-11-28'], d300: ['2027-11-25'] });
  expect(r.flag).toMatch(/Thanksgiving 2027: S1, T \(IR South\) holds Thu Nov 25 only, not Sat–Sun Nov 27–28, 2027/);
  expect(r.flag).toMatch(/nobody is on holiday call for those days/);
  expect(r.plan).toEqual({ changes: 1, weekend: 0, partial: [{ name: 'Thanksgiving', year: 2027, holders: [
    { physId: 1, group: 'IR-South', dates: ['2027-11-27', '2027-11-28'] }, { physId: 300, group: 'DR', dates: ['2027-11-25'] }] }] });
  expect(r.draw.n).toBe(0);                                                  // the partial holder keeps the slot: no second physician
  expect(r.draw.box).not.toContain('All holiday slots are already assigned');
  expect(r.draw.box).toMatch(/Held only in part — not drawn again:[^.]*Thanksgiving \[IR South\] — S1, T holds Thu Nov 25 only, and nobody is on holiday call for Sat–Sun Nov 27–28, 2027/);
  expect(r.sanity.status).toBe('warn');
  expect(r.sanity.detail).toMatch(/Thanksgiving 2027: S1, T \(IR South\) holds only part of the block/);
  expect(r.readOnly).toEqual({ saves: 0, undo: 0, same: true });
  expect(r.confirm).toMatch(/Thanksgiving 2027 \(Thu Nov 25 \+ Sat–Sun Nov 27–28, 2027\) is held only in part/);
  expect(r.confirm).toMatch(/IR South: S1, T holds Thu Nov 25 only and gets Sat–Sun Nov 27–28/);
  expect(r.confirm).toMatch(/DR: D300, T holds Sat–Sun Nov 27–28 only and gets Thu Nov 25/);
  expect(r.ir).toEqual(['1:2027-11-25', '1:2027-11-27', '1:2027-11-28']);
  expect(r.dr).toEqual(['300:2027-11-25', '300:2027-11-27', '300:2027-11-28']);
  expect(r.north).toEqual(['11:2027-11-25']);                                // history: untouched
  expect(r.south).toEqual({ '2027-11-25': '1:daily:HOLIDAY', '2027-11-26': '1:weekend:HOLIDAY', '2027-11-28': '1:weekend:HOLIDAY' });
  expect(r.pillAfter).toContain('DR: 1/1'); expect(r.pillAfter).toContain('IR South: 1/1'); expect(r.pillAfter).not.toContain('partial');
  expect(r.planAfter).toBe(0);
  expect(r.reload).toEqual({ saves: 0, same: true });
});

test('A1-1: Import official holidays also completes a partial holder, and a block date already past is never added', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 10, 26, 12));                 // Fri Nov 26, 2027: Thanksgiving Thursday is over
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows });
    await P.nav('define'); await P.load();
    document.getElementById('holoff-year').value = '2027';
    const before = P.snap();
    P.gesture(); await importOfficialHolidays(); await P.wait(30);
    out.confirm = P.asked.find(m => /held only in part/.test(m)) || '';
    out.south = P.rows('IR-South'); out.north = P.rows('IR-North');
    out.audit = (S.auditLog || []).filter(e => e.action === 'holidayDef.importOfficial').map(e => e.detail.broughtInLine)[0];
    out.pill = P.pill('Thanksgiving');
    // an import that also creates definitions is ONE undo step: the new definitions and the completed block
    P.build({ defs: defs.slice(0, 2), rows }); await P.nav('define'); await P.load();
    document.getElementById('holoff-year').value = '2027';
    const before2 = P.snap();
    P.gesture(); await importOfficialHolidays(); await P.wait(30);
    out.created = S.holidayDefs.length - 2;
    undoLastEdit(); await P.wait(30);
    out.undone = P.snap() === before2;
    return out;
  }, {
    // every 2027 call holiday is defined (so the import has nothing to create), Thanksgiving is held in part
    defs: [def(51, 'Thanksgiving', TG), def(52, 'Christmas Day', XM), def(53, "New Year's", ['2027-12-31', '2028-01-01', '2028-01-02'])],
    rows: rowsFor(61, 'Thanksgiving', TG_THU, 1, 'IR-South')                  // South: Thursday only → gets Sat–Sun
      .concat(rowsFor(63, 'Thanksgiving', ['2027-11-27', '2027-11-28'], 11, 'IR-North')),   // North: the weekend only → Thursday is past
  });
  expect(r.confirm).toMatch(/IR South: S1, T holds Thu Nov 25 only and gets Sat–Sun Nov 27–28/);
  expect(r.confirm).not.toMatch(/N11/);
  expect(r.south).toEqual(['1:2027-11-25', '1:2027-11-27', '1:2027-11-28']);
  expect(r.north).toEqual(['11:2027-11-27', '11:2027-11-28']);                // the past Thursday is left as it was worked
  expect(r.audit).toContain('Thanksgiving 2027 (whole block)');
  expect(r.pill).toMatch(/IR North: 0\/1 \+ 1 partial — N11, T lacks Thu Nov 25/);   // still said, never silent
  expect(r.created).toBeGreaterThan(0);
  expect(r.undone).toBe(true);
});

// ── F16 / A1-14 ───────────────────────────────────────────────────────────────────────────────────────────
test('F16 / A1-14: Assign Holiday Call assigns the whole block when name + Year + date match a definition — rows, IR calls and the e-mail cover every day; "this date only" stays possible and shows as partial', async ({ page }) => {
  const r = await page.evaluate(async ({ defs }) => {
    const P = window.P1, out = {};
    P.build({ defs });
    await P.nav('assignments');
    out.added = [P.assign(1, '2027-11-25', 'IR-South', 'Thanksgiving', 2026), P.assign(300, '2027-11-27', 'DR', 'thanksgiving', 2027)];
    out.confirm = P.asked.find(m => /is one block/.test(m)) || '';
    out.ir = P.rows('IR-South'); out.dr = P.rows('DR');
    out.years = [...new Set(S.holidays.map(h => h.name + ' ' + h.year))];
    out.south = P.onCall(['2027-11-25', '2027-11-26', '2027-11-27', '2027-11-28'], 'South');
    out.mail = P.mails.filter(m => m.physId === 1).map(m => m.body)[0] || '';
    out.audit = (S.auditLog || []).filter(e => e.action === 'holiday.add').map(e => e.detail.dates);
    out.reload = await P.load();
    out.undo = _undoStack.length;
    await P.nav('define'); out.pill = P.pill('Thanksgiving');
    await P.nav('autoassign'); out.draw = P.draw(2027, 'IR-South').n;
    // "this date only": Cancel at the block question, OK at the next one
    await P.nav('assignments');
    P.asked.length = 0; P.answer = m => !/is one block/.test(m);
    out.addedOne = P.assign(11, '2027-11-25', 'IR-North', 'Thanksgiving', 2027);
    out.askedOne = P.asked.filter(m => /only\?/.test(m)).map(m => m.split('\n')[0]);
    out.north = P.rows('IR-North');
    await P.nav('define'); out.pillOne = P.pill('Thanksgiving');
    // Cancel at both questions: nothing is assigned
    await P.nav('assignments');
    P.answer = () => false;
    out.addedNone = P.assign(12, '2027-11-25', 'IR-North', 'Thanksgiving', 2027);
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG)] });
  expect(r.added).toEqual([3, 3]);                                           // rs-v141: [1, 1]
  expect(r.confirm).toContain('"Thanksgiving" 2027 is one block: Thu Nov 25 + Sat–Sun Nov 27–28, 2027');
  expect(r.confirm).toContain('OK: assign S1 the whole block (3 days)');
  expect(r.ir).toEqual(['1:2027-11-25', '1:2027-11-27', '1:2027-11-28']);
  expect(r.dr).toEqual(['300:2027-11-25', '300:2027-11-27', '300:2027-11-28']);
  expect(r.years).toEqual(['Thanksgiving 2027']);                            // filed with the definition (rs-v135), as before
  expect(r.south).toEqual(WKND);
  expect(r.mail).toContain('Dates: Thu Nov 25 + Sat–Sun Nov 27–28, 2027 (2027-11-25, 2027-11-27, 2027-11-28)');
  expect(r.audit).toEqual([TG, TG]);
  expect(r.reload).toEqual({ saves: 0, same: true });
  expect(r.pill).toContain('DR: 1/1'); expect(r.pill).toContain('IR South: 1/1');
  expect(r.draw).toBe(0);
  expect(r.addedOne).toBe(1);
  expect(r.askedOne).toEqual(['Assign N11 Thu Nov 25, 2027 only?']);
  expect(r.north).toEqual(['11:2027-11-25']);
  expect(r.pillOne).toMatch(/IR North: 0\/1 \+ 1 partial — N11, T lacks Sat–Sun Nov 27–28/);
  expect(r.addedNone).toBe(0);
});

test('F01: a holiday moved to another date keeps its holder — they get the new date, and the old day goes with their say-so', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows });
    await P.nav('define'); await P.load();
    P.editDef(57, { remove: ['2027-11-24'], add: ['2027-11-25'] });           // entered a day early: Wed → Thu
    out.asked = P.asked.filter(m => /whole block|taken out of/.test(m)).map(m => m.split('\n')[0]);
    out.gets = (P.asked.find(m => /whole block/.test(m)) || '').match(/IR South: [^\n]*/)[0];
    out.rows = P.rows('IR-South');
    out.calls = S.irCalls.map(c => `${c.date}:${c.callType}:${c.physId}`);
    out.shifts = S.irShifts.map(s => `${s.date}:${s.physId}`);
    out.reload = await P.load();
    return out;
  }, { defs: [def(57, 'Founders Day', ['2027-11-24'])], rows: rowsFor(91, 'Founders Day', ['2027-11-24'], 1, 'IR-South') });
  expect(r.asked.length).toBe(2);
  expect(r.gets).toBe('IR South: S1, T holds it and gets the added day');
  expect(r.rows).toEqual(['1:2027-11-25']);                                  // rs-v141: ['1:2027-11-24'] — an entry outside the holiday, nobody on the new date
  expect(r.calls).toEqual(['2027-11-25:daily:1']);
  expect(r.shifts).toEqual(['2027-11-25:1']);
  expect(r.reload).toEqual({ saves: 0, same: true });
});

test('F16 / F17: a day of the block that is already past is left as it was worked — Assign adds only the days from today on, and ↔ offers "From today on"', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 10, 26, 12));                 // Fri Nov 26, 2027: Thanksgiving Thursday is over
  const r = await page.evaluate(async ({ defs, calls }) => {
    const P = window.P1, out = {};
    // nobody held Thanksgiving; the regular caller (2) worked Thursday. Assign physician 1 by the Saturday.
    P.build({ defs, calls });
    await P.nav('assignments');
    out.added = P.assign(1, '2027-11-27', 'IR-South', 'Thanksgiving', 2027);
    out.confirm = P.asked.find(m => /is one block/.test(m)) || '';
    out.rows = P.rows('IR-South');
    out.thu = P.onCall(['2027-11-25', '2027-11-27'], 'South');
    // ↔ on a block that straddles today: physician 1 worked Thursday and hands the weekend to physician 3
    P.build({ defs, rows: ['2027-11-25', '2027-11-27', '2027-11-28'].map((d, i) => ({ id: 61 + i, name: 'Thanksgiving', year: 2027, date: d, physId: 1, group: 'IR-South', notes: 'Auto-lottery (weighted)' })) });
    await P.nav('assignments'); await P.load();
    out.offered = P.reassign(62, 3, 'rest');
    out.after = { rows: P.rows('IR-South'), south: P.onCall(['2027-11-25', '2027-11-27'], 'South'), toast: P.toasts.join(' | '), plan: _holAlignPlan().changes, reload: await P.load() };
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG)], calls: [{ id: 900, physId: 2, date: '2027-11-25', callType: 'daily', irGroup: 'South', site: '', notes: 'Auto' }] });
  expect(r.added).toBe(2);
  expect(r.confirm).toContain('Thu Nov 25, 2027 is already past and is left as worked');
  expect(r.confirm).toContain('OK: assign S1 the whole block (2 days: Sat–Sun Nov 27–28, 2027)');
  expect(r.rows).toEqual(['1:2027-11-27', '1:2027-11-28']);
  expect(r.thu).toEqual({ '2027-11-25': '2:daily:Auto', '2027-11-27': '1:weekend:HOLIDAY' });   // the call worked on Thursday stays
  expect(r.offered).toEqual(['block', 'rest*', 'one']);                      // three choices here; "From today on" was picked
  expect(r.after.rows).toEqual(['1:2027-11-25', '3:2027-11-27', '3:2027-11-28']);
  expect(r.after.south).toEqual({ '2027-11-25': '1:daily:HOLIDAY', '2027-11-27': '3:weekend:HOLIDAY' });
  expect(r.after.toast).toMatch(/S3, T holds Sat–Sun Nov 27–28 of Thanksgiving; S1, T keeps Thu Nov 25/);
  expect(r.after.plan).toBe(0);                                              // nothing offers to give physician 1 the weekend back
  expect(r.after.reload).toEqual({ saves: 0, same: true });
});

// ── A1-9 ──────────────────────────────────────────────────────────────────────────────────────────────────
test('A1-9: assigning a physician to a pool whose slot is already held asks first — replace, add anyway, or go back — and never makes two holders without a word', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    const start = async () => { P.build({ defs, rows }); await P.nav('assignments'); await P.load(); };
    const holders = () => [...new Set(S.holidays.filter(h => h.group === 'IR-South').map(h => h.physId))].sort();
    const thu = () => S.irCalls.filter(c => c.irGroup === 'South' && c.date === '2027-11-25').map(c => c.physId);
    const strayShifts = () => S.irShifts.filter(s => /^Auto-paired with IR call/.test(s.notes || '') && !S.irCalls.some(c => c.physId === s.physId && c.date === s.date && c.callType === 'daily')).map(s => s.physId);
    // 1. go back: Cancel at both questions
    await start(); const s0 = P.snap();
    P.answer = m => !/already held/.test(m) && !/as well\?/.test(m);
    P.assign(3, '2027-11-25', 'IR-South', 'Thanksgiving', 2027);
    out.back = { asked: P.asked.filter(m => /already held/.test(m)).length, same: P.snap() === s0 };
    out.question = P.asked.find(m => /already held/.test(m)) || '';
    // 2. replace: OK at the first question — the other holder's whole block goes, with their call and shift
    await start(); P.answer = null;
    P.assign(3, '2027-11-25', 'IR-South', 'Thanksgiving', 2027);
    out.replace = { holders: holders(), rows: P.rows('IR-South'), thu: thu(), stray: strayShifts(), wk: P.onCall(['2027-11-27'], 'South')['2027-11-27'],
      audit: (S.auditLog || []).filter(e => e.action === 'holiday.replace').map(e => e.detail.removed.map(x => x.physId + ':' + x.date)) };
    undoLastEdit(); await P.wait(30);
    out.replaceUndone = { holders: holders(), thu: thu() };
    redoLastEdit(); await P.wait(30);
    out.replace.reload = await P.load();
    // 3. add anyway: Cancel at the first question, OK at the second
    await start(); P.answer = m => !/already held/.test(m);
    P.assign(3, '2027-11-25', 'IR-South', 'Thanksgiving', 2027);
    out.both = { holders: holders(), asked: P.asked.filter(m => /as well\?/.test(m)).length };
    await P.nav('define'); out.pillBoth = P.pill('Thanksgiving');
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG)], rows: rowsFor(61, 'Thanksgiving', TG, 1, 'IR-South') });
  // rs-v141: nothing was asked and physician 3 was added next to physician 1
  expect(r.question).toMatch(/IR South holiday call for Thu Nov 25 \+ Sat–Sun Nov 27–28, 2027 is already held: S1, T \(Thu Nov 25 \+ Sat–Sun Nov 27–28, 2027, through "Thanksgiving"\)\. The pool has 1 slot for it\./);
  expect(r.question).toContain("OK: replace — S1, T's assignment (Thu Nov 25 + Sat–Sun Nov 27–28, 2027) is removed and S3 takes the call.");
  expect(r.back).toEqual({ asked: 1, same: true });
  expect(r.replace.holders).toEqual([3]);
  expect(r.replace.rows).toEqual(['3:2027-11-25', '3:2027-11-27', '3:2027-11-28']);
  expect(r.replace.thu).toEqual([3]);
  expect(r.replace.wk).toBe('3:weekend:HOLIDAY');
  expect(r.replace.stray).toEqual([]);                                       // nobody keeps a paired shift for a call that is not theirs
  expect(r.replace.audit).toEqual([['1:2027-11-25', '1:2027-11-27', '1:2027-11-28']]);
  expect(r.replace.reload).toEqual({ saves: 0, same: true });
  expect(r.replaceUndone).toEqual({ holders: [1], thu: [1] });               // one Undo: the old holder back, with the call
  expect(r.both).toEqual({ holders: [1, 3], asked: 1 });
  expect(r.pillBoth).toContain('IR South: 2/1');                             // and it is visible: more holders than slots
});

// ── F17 / A1-7 ────────────────────────────────────────────────────────────────────────────────────────────
test('F17: ↔ Reassign and ✕ act on the whole block of that physician, holiday and pool by default; "this date only" is an explicit choice', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows });
    await P.nav('assignments'); await P.load();
    // ↔ on the Thursday rows: the dialog offers both scopes, the block is the default
    out.offered = P.reassign(61, 2);
    P.reassign(65, 301);
    out.title = document.getElementById('link-modal-title').textContent;
    out.ir = P.rows('IR-South'); out.dr = P.rows('DR');
    out.south = P.onCall(['2027-11-25', '2027-11-27'], 'South');
    out.audit = (S.auditLog || []).filter(e => e.action === 'holiday.reassign').map(e => `${e.detail.from}→${e.detail.to} ${e.detail.scope} ${(e.detail.dates || []).join(',')}`);
    out.reload = await P.load();
    await P.nav('define'); out.pill = P.pill('Thanksgiving');
    // "this date only": Saturday goes to physician 3, physician 2 keeps Thursday and Sunday
    await P.nav('assignments'); P.toasts.length = 0;
    P.reassign(62, 3, 'one');
    out.one = { ir: P.rows('IR-South'), toast: P.toasts.join(' | '), thu: P.onCall(['2027-11-25'], 'South')['2027-11-25'] };
    out.oneReload = await P.load();                                                // whoever the calendar shows on the shared weekend, a reload agrees
    await P.nav('define'); out.pillOne = P.pill('Thanksgiving');
    out.onePlan = _holAlignPlan().changes;                                   // the days one of them lacks are the other's: nothing to "fix"
    // ✕ on one DR row: the whole block goes by default
    await P.nav('assignments'); P.asked.length = 0;
    await P.del(66);
    out.delDialog = P.asked.find(m => /^DIALOG: Delete holiday assignment/.test(m)) || '';
    out.drAfter = P.rows('DR');
    out.delAudit = (S.auditLog || []).filter(e => e.action === 'holiday.delete').map(e => `${e.detail.scope} ${(e.detail.dates || [e.detail.date]).join(',')}`);
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG)], rows: rowsFor(61, 'Thanksgiving', TG, 1, 'IR-South').concat(rowsFor(65, 'Thanksgiving', TG, 300, 'DR')) });
  expect(r.offered).toEqual(['block*', 'one']);
  expect(r.ir).toEqual(['2:2027-11-25', '2:2027-11-27', '2:2027-11-28']);     // rs-v141: ['1:…27', '1:…28', '2:…25'] — the block was split
  expect(r.dr).toEqual(['301:2027-11-25', '301:2027-11-27', '301:2027-11-28']);
  expect(r.south).toEqual({ '2027-11-25': '2:daily:HOLIDAY', '2027-11-27': '2:weekend:HOLIDAY' });
  expect(r.audit).toEqual(['1→2 block 2027-11-25,2027-11-27,2027-11-28', '300→301 block 2027-11-25,2027-11-27,2027-11-28']);
  expect(r.reload).toEqual({ saves: 0, same: true });
  expect(r.pill).toContain('DR: 1/1'); expect(r.pill).toContain('IR South: 1/1'); expect(r.pill).not.toContain('partial');
  expect(r.one.ir).toEqual(['2:2027-11-25', '2:2027-11-28', '3:2027-11-27']);
  expect(r.one.toast).toMatch(/S3, T holds Sat Nov 27 of Thanksgiving; S2, T keeps Thu Nov 25 \+ Sun Nov 28\. The holiday shows as partly held\./);
  expect(r.one.thu).toBe('2:daily:HOLIDAY');
  expect(r.oneReload).toEqual({ saves: 0, same: true });
  expect(r.pillOne).toMatch(/IR South: 0\/1 \+ 2 partial/);
  expect(r.onePlan).toBe(0);
  expect(r.delDialog).toMatch(/The whole block — Thu Nov 25 \+ Sat–Sun Nov 27–28, 2027 \(3 days\)/);
  expect(r.delDialog).toMatch(/This date only \(Sat Nov 27\)/);
  expect(r.drAfter).toEqual([]);                                             // rs-v141: the other two days stayed
  expect(r.delAudit).toEqual(['block 2027-11-25,2027-11-27,2027-11-28']);
});

test('F17: the real ✕ and ↔ dialogs — the whole block is preselected, and picking "This date only" removes or moves just that day', async ({ page }) => {
  await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1;
    P.build({ defs, rows });
    _rsConfirm = P.rsConfirm0;                                               // the app's own dialog, not the stub
    await P.nav('assignments'); await P.load();
  }, { defs: [def(51, 'Thanksgiving', TG)], rows: rowsFor(61, 'Thanksgiving', TG, 1, 'IR-South').concat(rowsFor(65, 'Thanksgiving', TG, 300, 'DR')) });
  // ✕ on the DR Saturday row → the dialog opens with "The whole block" checked
  await page.evaluate(() => { window.__del = deleteHoliday(66); });
  const dlg = page.locator('[role="dialog"][aria-labelledby="rs-confirm-title"]');
  await expect(dlg.locator('input[name="hol-scope"][value="block"]')).toBeChecked();
  await expect(dlg).toContainText('The whole block — Thu Nov 25 + Sat–Sun Nov 27–28, 2027 (3 days)');
  await dlg.locator('input[name="hol-scope"][value="one"]').check();
  await dlg.locator('[data-rs-action="ok"]').click();
  await page.evaluate(() => window.__del);
  expect(await page.evaluate(() => window.P1.rows('DR'))).toEqual(['300:2027-11-25', '300:2027-11-28']);
  // ✕ again on the Thursday row, nothing picked: the rest of the block goes
  await page.evaluate(() => { window.__del = deleteHoliday(65); });
  await expect(dlg.locator('input[name="hol-scope"][value="block"]')).toBeChecked();
  await dlg.locator('[data-rs-action="ok"]').click();
  await page.evaluate(() => window.__del);
  expect(await page.evaluate(() => window.P1.rows('DR'))).toEqual([]);
  // ↔ on the IR Thursday row: the modal names the block and moves all of it unless "This date only" is picked
  await page.evaluate(() => reassignHoliday(61));
  const modal = page.locator('#link-modal');
  await expect(modal.locator('#link-modal-title')).toHaveText('Reassign Holiday — Thanksgiving (Thu Nov 25 + Sat–Sun Nov 27–28, 2027)');
  await expect(modal.locator('input[name="hol-scope"][value="block"]')).toBeChecked();
  await modal.locator('#hol-reassign-sel').selectOption('2');
  await modal.locator('input[name="hol-scope"][value="one"]').check();
  await modal.getByRole('button', { name: 'Save' }).click();
  expect(await page.evaluate(() => window.P1.rows('IR-South'))).toEqual(['1:2027-11-27', '1:2027-11-28', '2:2027-11-25']);
  await page.evaluate(() => reassignHoliday(62));
  await modal.locator('#hol-reassign-sel').selectOption('3');
  await modal.getByRole('button', { name: 'Save' }).click();
  expect(await page.evaluate(() => window.P1.rows('IR-South'))).toEqual(['2:2027-11-25', '3:2027-11-27', '3:2027-11-28']);   // 1's block (Sat + Sun) moved as one
});

test('A1-7: deleting ONE day of a held block keeps the IR call of a slot the holder still has a day on — what the IR calendar shows is what a reload shows, and that reload saves nothing', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    P.build({ defs, rows });
    await P.nav('assignments'); await P.load();
    await P.del(72, 'one');                                                  // ✕ on the Saturday row → "This date only"
    out.rows = P.rows('IR-South');
    out.after = P.onCall(['2027-12-24', '2027-12-26'], 'South');
    out.reload = await P.load();
    out.afterReload = P.onCall(['2027-12-24', '2027-12-26'], 'South');
    await P.nav('define'); out.pill = P.pill('Christmas Day');
    // the last day on the slot: now the call goes
    await P.nav('assignments');
    await P.del(71, 'one'); await P.del(73, 'one');
    out.gone = { rows: P.rows('IR-South'), calls: S.irCalls.length, reload: await P.load() };
    return out;
  }, { defs: [def(52, 'Christmas Day', XM)], rows: rowsFor(71, 'Christmas Day', XM, 1, 'IR-South') });
  expect(r.rows).toEqual(['1:2027-12-24', '1:2027-12-26']);
  expect(r.after).toEqual({ '2027-12-24': '1:weekend:HOLIDAY', '2027-12-26': '1:weekend:HOLIDAY' });   // rs-v141: '—' until the next load
  expect(r.afterReload).toEqual(r.after);
  expect(r.reload).toEqual({ saves: 0, same: true });                        // rs-v141: the load put the call back and saved
  expect(r.pill).toMatch(/IR South: 0\/1 \+ 1 partial — S1, T lacks Sat Dec 25/);
  expect(r.gone).toEqual({ rows: [], calls: 0, reload: { saves: 0, same: true } });
});

// ── A1-8 ──────────────────────────────────────────────────────────────────────────────────────────────────
test('A1-8: one Undo after a holiday operation puts back the state before it — the assignment with its IR call and shift, the definition with its assignments', async ({ page }) => {
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.P1, out = {};
    const state = () => JSON.stringify({ defs: S.holidayDefs.map(d => d.name + ':' + d.dates.join(',')), rows: S.holidays.map(h => `${h.date}:${h.physId}:${h.group}`).sort(),
      calls: S.irCalls.map(c => `${c.callType}:${c.date}:${c.physId}`).sort(), shifts: S.irShifts.map(s => `${s.date}:${s.physId}`).sort(), dr: S.drShifts.length });
    const scenario = async (tab, op) => {
      P.build({ defs, rows }); await P.nav(tab); await P.load();
      // an earlier, unrelated edit (its own gesture)
      P.gesture(); S.drShifts.push({ id: S.nextId++, physId: 300, date: '2027-03-01', shift: '1st', site: 'CHN', sub: '', notes: 'an earlier edit' }); triggerSave();
      const before = state(), steps = _undoStack.length;
      await op(); await P.wait(20);
      const changed = state() !== before, added = _undoStack.length - steps;
      undoLastEdit(); await P.wait(30);
      return { changed, steps: added, undone: state() === before };
    };
    out.delBlock = await scenario('assignments', () => P.del(61));
    out.delOne = await scenario('assignments', () => P.del(61, 'one'));
    out.cascade = await scenario('define', async () => { P.gesture(); deleteHolDef(51); });   // OK = the definition and its assignments
    out.add = await scenario('assignments', async () => { P.assign(11, '2027-11-25', 'IR-North', 'Thanksgiving', 2027); });
    out.reassign = await scenario('assignments', async () => { P.reassign(61, 2); });
    out.edit = await scenario('assignments', async () => {
      P.gesture(); _editingHolId = 61; ['holf-yr', 'holf-grp', 'holf-name'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
      renderHolTable(); document.getElementById('hol-edit-phys-61').value = '3'; saveEditHoliday(61);
    });
    return out;
  }, { defs: [def(51, 'Thanksgiving', TG, { drSlots: 0 })], rows: rowsFor(61, 'Thanksgiving', TG, 1, 'IR-South') });
  // rs-v141: the ring held the state after the FIRST write — the row came back without its IR call, the
  // assignments without their definition, an added row stayed while its call and shift went.
  const ok = { changed: true, steps: 1, undone: true };
  expect(r).toEqual({ delBlock: ok, delOne: ok, cascade: ok, add: ok, reassign: ok, edit: ok });
});

// ── rs-v144 fix stage: the attack on the merged holiday batch (lifecycle) ─────────────────────────────────────
// Each of these failed on the merged batch before the fix stage (window.A1: holiday-v144-a1-lib.js).
//  • v144-A1-01 / 01b  ↔ "From today on" / "This date only" / ✏ on one day of a weekend took the Fri→Mon call from
//                      the holder who keeps the other days (a past, worked Friday included).
//  • v144-A1-02 / 03   the whole-block pass judged "open" per definition: Fix now gave a day whose call another
//                      holiday's holder is on (undoing a "Keep"); Fix now did not end with the mirror.
//  • v144-A1-07        Define Holidays → Edit, Delete definition (with assignments) and Fix now wrote into a locked month.
//  • v144-A1-08        ✏ Edit and Delete definition wrote no audit entry.

test('v144-A1-01: ↔ "From today on" on a holiday weekend leaves the past Friday\'s IR weekend call with the holder who worked it', async ({ page }) => {
  await bootA1(page, [2026, 11, 26]);                               // Sat Dec 26, 2026 — Christmas weekend, Friday already worked
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    await P.nav('assignments');
    out.before = P.onCall(['2026-12-25'], 'South');
    out.offered = P.reassign(9001, 2, 'rest');                      // ↔ on the Saturday row → "From today on" → S2
    out.scopeText = P.scopeText;
    out.rows = P.rows('IR-South');
    out.after = P.onCall(['2026-12-25', '2026-12-27'], 'South');
    out.conflicts = _holIRConflicts().map(s => `${s.key} ${s.holders.map(x => x.physId).join('/')} on calendar ${s.winner.physId}`);
    return out;
  }, { defs: [defY(1, 'Christmas Day', 2026, XM26)], rows: rowsY(9000, 'Christmas Day', 2026, XM26, 1, 'IR-South') });
  expect(r.before).toEqual({ '2026-12-25': '1:weekend:HOLIDAY' });
  expect(r.offered).toEqual(['block', 'rest*', 'one']);
  expect(r.scopeText).toContain('Fri Dec 25 stays as it was worked');
  expect(r.rows).toEqual(['1:2026-12-25', '2:2026-12-26', '2:2026-12-27']);
  // The dialog promised the Friday "stays as it was worked". The weekend call is ONE record dated Friday
  // (Fri→Mon): handing it to S2 rewrote who was on IR call yesterday (before the fix: '2:weekend:HOLIDAY').
  expect(r.after['2026-12-25']).toBe('1:weekend:HOLIDAY');
});

test('v144-A1-01b: ↔ "This date only" (or ✏) on the Saturday of a Fri–Sun block does not take the weekend call from the holder who keeps Friday and Sunday', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    await P.nav('assignments');
    P.reassign(9001, 2, 'one');
    out.toast = P.toasts.find(t => /partly held/.test(t)) || '';
    out.reassign = P.onCall(['2027-12-24'], 'South');
    out.conflicts = _holIRConflicts().length;
    // the same through ✏ on the Saturday row (it asks first: "This changes Sat Dec 25 only. S1 keeps …")
    P.build({ defs, rows, sync: true });
    await P.nav('assignments');
    startEditHoliday(9001); await P.wait(10);
    document.getElementById('hol-edit-phys-9001').value = '2';
    P.gesture(); saveEditHoliday(9001); await P.wait(10);
    out.asked = P.asked.find(m => /only/.test(m)) || '';
    out.edit = P.onCall(['2027-12-24'], 'South');
    return out;
  }, { defs: [defY(1, 'Christmas Day', 2027, XM27)], rows: rowsY(9000, 'Christmas Day', 2027, XM27, 1, 'IR-South') });
  expect(r.toast).toContain('S1, T keeps Fri Dec 24 + Sun Dec 26');
  expect(r.conflicts).toBe(1);                                      // shown as two holders of one call — fine
  // …but the calendar must keep whoever is on it (the slot plan's own rule 1); observed: S2 got Fri→Mon.
  expect(r.reassign).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
  expect(r.asked).toContain('keeps');
  expect(r.edit).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
});

test('v144-A1-02: after "Keep" settles a two-holder slot, the whole-block pass does not hand the slot back to the other definition\'s holder (Unfilled, the notice and Fix now)', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    await P.nav('assignments');
    out.conflict0 = _holIRConflicts().map(s => `${s.key} ${s.holders.map(x => x.physId).join('/')}`);
    P.gesture(); await holConflictKeep('South', 'weekend', '2027-12-24', 1);   // the owner picks S1 for the weekend
    out.kept = P.onCall(['2027-12-24'], 'South');
    const plan = _holAlignPlan();
    // what the whole-block pass proposes: giving someone a call slot that another holder of the pool is on
    out.takes = plan.partial.flatMap(it => it.displaced.filter(c => c.kind === 'irCall' && /\(Holiday\)/.test(c.notes || '')).map(c => `${it.name}: ${c.by} takes ${c.physId}'s ${c.date}`));
    out.unfilled = S.holidayDefs.flatMap(d => _holOpenIRCall(d).filter(o => o.pool === 'South').map(o => `${d.name} ${o.kind} ${o.dates.join('+')}`));
    out.notice = (_holAlignWarnHtml(null) || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    P.asked.length = 0; P.gesture(); await holAlignQuick(); await P.wait(30);
    out.confirm = P.asked[0] || '';
    out.after = P.onCall(['2027-12-24'], 'South');
    out.conflict1 = _holIRConflicts().length;
    // Define Holidays → Edit a Thursday-only "Christmas Eve" (S2) adding Fri Dec 24, which S1 is on through
    // "Christmas Day": S2 gets the day (the block is one unit), S1 stays on the call, and the two holders are SHOWN
    P.build({ defs: [defs[0], Object.assign({}, defs[1], { dates: ['2027-12-23'] })], rows: rows.filter(h => h.date !== '2027-12-24' || h.physId === 1), sync: true });
    await P.nav('defs');
    P.editDef(2, { add: ['2027-12-24'] });
    out.editAsked = P.asked.find(m => /will both hold/.test(m)) || '';
    out.editRows = P.rows('IR-South');
    out.editOn = P.onCall(['2027-12-24'], 'South');
    out.editConflicts = _holIRConflicts().map(s => `${s.key} ${s.holders.map(x => x.physId).join('/')} on calendar ${s.winner.physId}`);
    out.editLoad = await P.load();
    return out;
  }, {
    defs: [defY(1, 'Christmas Day', 2027, XM27), defY(2, 'Christmas Eve', 2027, ['2027-12-23', '2027-12-24'])],
    rows: rowsY(9000, 'Christmas Day', 2027, XM27, 1, 'IR-South').concat(rowsY(9100, 'Christmas Eve', 2027, ['2027-12-23', '2027-12-24'], 2, 'IR-South')),
  });
  expect(r.conflict0).toEqual(['South|weekend|2027-12-24 1/2']);
  expect(r.kept).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
  // rs-v144 merged batch, before the fix: ["Christmas Eve: 2 takes 1's 2027-12-24"] — _holDateOpen judges "open" per definition, not per call slot.
  expect(r.takes).toEqual([]);
  // rs-v144 merged batch, before the fix: "Christmas Eve partial 2027-12-24" — Unfilled lists a day S1 is on holiday call for.
  expect(r.unfilled).toEqual([]);
  // rs-v144 merged batch, before the fix: "… until it is fixed nobody is on holiday call for those days. Fix now"
  expect(r.notice).not.toContain('nobody is on holiday call');
  // rs-v144 merged batch, before the fix: the confirm says "replaces S1, T's holiday IR South weekend call" AND "Nobody's assignment changes
  // hands except the regular calls named above"; Apply moves the call to S2 and re-creates the conflict.
  expect(r.after).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
  expect(r.conflict1).toBe(0);
  expect(r.editAsked).toContain('S1, T stays on the IR calendar');
  expect(r.editRows).toEqual(['1:2027-12-24', '1:2027-12-25', '1:2027-12-26', '2:2027-12-23', '2:2027-12-24']);
  expect(r.editOn).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
  expect(r.editConflicts).toEqual(['South|weekend|2027-12-24 1/2 on calendar 1']);
  expect(r.editLoad).toEqual({ saves: 0, same: true, audit: 0 });
});

test('v144-A1-03: "Fix now" never hands a holder a day whose IR call another holiday\'s holder is on, and it ends with the mirror a load runs — the calendar matches the plan and the next load saves nothing', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows, defs2, rows2, calls2 }) => {
    const P = window.A1, out = {};
    // 1. S1 holds "Christmas Eve" (Thu Dec 23); S2 holds Fri–Sun of a Thu–Sun "Christmas Day": the Thursday is S1's call
    P.build({ defs, rows, sync: true });
    out.before = { on: P.onCall(['2027-12-23'], 'South'), check: P.check(), load: await P.load() };
    out.plan = _holAlignPlan().changes;
    P.gesture(); await holAlignQuick(); await P.wait(30);
    out.on = P.onCall(['2027-12-23'], 'South');
    out.check = P.check();
    out.shifts = P.shifts().filter(s => s.includes('2027-12-23'));
    out.load = await P.load();
    // 2. a partial holder (Thanksgiving Thu only) completed by Fix now: their call takes the regular weekend call
    P.build({ defs: defs2, rows: rows2, calls: calls2, sync: true });
    P.asked.length = 0; P.toasts.length = 0;
    P.gesture(); await holAlignQuick(); await P.wait(30);
    out.confirm2 = P.asked[0] || '';
    out.rows2 = P.rows('IR-South');
    out.on2 = P.onCall(['2027-11-25', '2027-11-26'], 'South');
    out.check2 = P.check();
    out.told2 = P.toasts.filter(t => /took the place of/.test(t));
    out.load2 = await P.load();
    return out;
  }, {
    defs: [defY(1, 'Christmas Eve', 2027, ['2027-12-23']), defY(2, 'Christmas Day', 2027, ['2027-12-23', '2027-12-24', '2027-12-25', '2027-12-26'])],
    rows: rowsY(9000, 'Christmas Eve', 2027, ['2027-12-23'], 1, 'IR-South').concat(rowsY(9100, 'Christmas Day', 2027, ['2027-12-24', '2027-12-25', '2027-12-26'], 2, 'IR-South')),
    defs2: [defY(1, 'Thanksgiving', 2027, TG27)],
    rows2: rowsY(9000, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South'),
    calls2: [{ id: 5001, physId: 3, date: '2027-11-26', callType: 'weekend', irGroup: 'South', site: 'STFS', notes: 'Auto' }],
  });
  expect(r.before.check).toEqual([]);
  expect(r.before.load).toEqual({ saves: 0, same: true, audit: 0 });
  expect(r.plan).toBe(0);                                           // S2's Thursday is S1's call: nothing to complete
  expect(r.on).toEqual({ '2027-12-23': '1:daily:HOLIDAY' });
  expect(r.check).toEqual([]);
  expect(r.shifts).toEqual(['1:2027-12-23:CHS:Auto-paired with IR call (holiday-sync)']);
  expect(r.load).toEqual({ saves: 0, same: true, audit: 0 });
  expect(r.confirm2).toContain("replaces S3, T's regular IR South weekend call");
  expect(r.rows2).toEqual(['1:2027-11-25', '1:2027-11-27', '1:2027-11-28']);
  expect(r.on2).toEqual({ '2027-11-25': '1:daily:HOLIDAY', '2027-11-26': '1:weekend:HOLIDAY' });
  expect(r.check2).toEqual([]);
  expect(r.told2.length).toBe(1);
  expect(r.load2).toEqual({ saves: 0, same: true, audit: 0 });
});

test('v144-A1-07: a locked month is not changed by Define Holidays → Edit, Delete definition (with assignments) or Fix now', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    const setup = () => { P.build({ defs, rows, sync: true }); _isRestoring = true; S.lockedMonths = ['2027-11']; _isRestoring = false; };
    setup(); await P.nav('defs');
    out.locked = isMonthLocked('2027-11-28');
    P.editDef(1, { remove: ['2027-11-28'] });
    out.editRemove = P.rows();
    setup(); await P.nav('defs');
    P.editDef(1, { add: ['2027-11-26'] });
    out.editAdd = P.rows();
    setup(); await P.nav('defs'); P.gesture(); deleteHolDef(1); await P.wait(10);
    out.defDelete = { rows: P.rows(), on: P.onCall(['2027-11-25', '2027-11-26'], 'South') };
    setup(); _isRestoring = true; S.holidays = S.holidays.filter(h => h.date !== '2027-11-28'); _isRestoring = false;
    P.gesture(); await holAlignQuick(); await P.wait(20);
    out.fixNow = P.rows();
    return out;
  }, { defs: [defY(1, 'Thanksgiving', 2027, TG27)], rows: rowsY(9000, 'Thanksgiving', 2027, TG27, 1, 'IR-South') });
  expect(r.locked).toBe(true);
  const all = ['1:2027-11-25', '1:2027-11-27', '1:2027-11-28'];
  // rs-v144 merged batch, before the fix: each of these writes into the locked November (addHoliday, ↔, ✕, ✏ and Keep all refuse with _canEditDate).
  expect(r.editRemove).toEqual(all);
  expect(r.editAdd).toEqual(all);
  expect(r.defDelete.rows).toEqual(all);
  expect(r.defDelete.on).toEqual({ '2027-11-25': '1:daily:HOLIDAY', '2027-11-26': '1:weekend:HOLIDAY' });
  expect(r.fixNow).toEqual(['1:2027-11-25', '1:2027-11-27']);
});

test('v144-A1-08: ✏ Edit (another physician) and Delete definition with its assignments leave an audit entry, as every other holiday operation does', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    await P.nav('assignments');
    S.auditLog = [];
    startEditHoliday(9000); await P.wait(10);
    document.getElementById('hol-edit-phys-9000').value = '2';
    P.gesture(); saveEditHoliday(9000); await P.wait(10);
    out.edited = P.rows();
    out.auditEdit = P.audits(/^holiday/);
    S.auditLog = [];
    await P.nav('defs'); P.gesture(); deleteHolDef(1); await P.wait(10);
    out.deleted = P.rows();
    out.auditDel = P.audits(/^holiday/);
    return out;
  }, { defs: [defY(1, 'Thanksgiving', 2027, ['2027-11-25'])], rows: rowsY(9000, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South') });
  expect(r.edited).toEqual(['2:2027-11-25']);
  expect(r.deleted).toEqual([]);
  // rs-v144 merged batch, before the fix: [] and [] (pre-existing on rs-v141 / rs-v143).
  expect(r.auditEdit.length).toBeGreaterThan(0);
  expect(r.auditDel.length).toBeGreaterThan(0);
});
