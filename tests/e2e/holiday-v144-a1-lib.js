// Test library for the rs-v144 fix-stage specs (the attack on the merged holiday batch, "v144-A1-…" in
// holiday-v144-p1-block.spec.js and holiday-v144-p2-mirror.spec.js). Not a spec.
// window.A1 — a synthetic practice (ids shaped like the live one) and the holiday operations, each through the
// app's own function the way its button calls it, plus A1.check(): the IR mirror against _holIRSlotPlan.
//   South: 1, 2, 3 · North: 11, 12, 13 · Western: nobody · DR: 300, 301, 302 · call-FTE physicians added per test.
const { openApp, launchSyntheticUser } = require('./helpers');

// Runs in the page: window.A1 — the practice and the operations, each through the app's own function the way
// its button calls it (as holiday-v144-p1-block.spec.js), plus P.check(): the IR mirror against _holIRSlotPlan.
function a1Install() {
  const clone = x => JSON.parse(JSON.stringify(x));
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const P = (window.A1 = { wait, asked: [], answer: null, toasts: [], mails: [] });
  window.confirm = m => { P.asked.push(String(m)); return P.answer ? !!P.answer(String(m)) : true; };
  window.alert = m => { P.asked.push('ALERT: ' + String(m)); };
  P.scope = 'block';
  _rsConfirm = async o => {
    P.asked.push('DIALOG: ' + String((o && o.title) || '') + ' | ' + String((o && o.bodyHtml) || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (typeof _holScopePick !== 'undefined') _holScopePick = P.scope;
    return true;
  };
  const toast0 = _toast; _toast = (m, k) => { P.toasts.push(String(m)); try { toast0(m, k); } catch (_) {} };
  _notify = async (kind, o) => { P.mails.push({ kind, physId: o.physId, body: String(o.body) }); };

  // South: 1, 2, 3 · North: 11, 12, 13 · Western: nobody · DR: 300…
  // opts.phys(list) may add / change physicians (call-FTE rows: irCallFte).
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
    if (opts.phys) opts.phys(S.physicians, base);
    S.irCalls = clone(opts.calls || []); S.irShifts = clone(opts.shifts || []); S.drShifts = []; S.weekendCalls = []; S.vacations = []; S.natLangRules = [];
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
    if (opts.sync) { _resyncAllHolidaysCore(); _undoStack = []; }
  };
  const KEYS = ['holidayDefs', 'holidays', 'irCalls', 'irShifts', 'drShifts', 'weekendCalls'];
  P.snap = () => JSON.stringify(KEYS.map(k => S[k]));
  P.gesture = () => { _undoLastSnapAt = 0; };
  // what a load / an update from another device does (the holiday re-sync runs inside _applyRemoteData)
  P.load = function (mutate) {
    const d = {}; _PERSISTED_KEYS.forEach(k => { if (S[k.key] !== undefined) d[k.key] = clone(S[k.key]); });
    if (mutate) mutate(d);
    S._lastLocalChange = 0; S._lastSaved = new Date(); d.savedAt = new Date(Date.now() + 60000 + (P._n = (P._n || 0) + 1000)).toISOString();
    const q0 = _dirtySeq, s0 = P.snap(), a0 = (S.auditLog || []).length; _applyRemoteData(d);
    return { saves: _dirtySeq - q0, same: P.snap() === s0, audit: (S.auditLog || []).length - a0 };
  };
  P.nav = async tab => { nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(20); if (tab) holTab(tab); await wait(10); };
  P.assign = function (pid, date, grp, name, yr) {
    P.gesture(); _populateHolPhysSel();
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('hol-phys', String(pid)); set('hol-date', date); set('hol-grp', grp); set('hol-name', name); set('hol-yr', String(yr || '')); set('hol-notes', '');
    set('hol-wshift', 'day'); set('hol-sub', '');
    const n0 = S.holidays.length; addHoliday(); return S.holidays.length - n0;
  };
  P.reassign = function (id, physId, scope) {
    P.gesture(); reassignHoliday(id);
    const s = document.getElementById('hol-reassign-sel'); s.value = String(physId);
    if (s.value !== String(physId)) throw new Error('reassign: physician not offered');
    if (scope && scope !== 'block') { const r = document.querySelector(`#link-modal-body input[name="hol-scope"][value="${scope}"]`); if (!r) throw new Error('scope not offered: ' + scope); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    const offered = [...document.querySelectorAll('#link-modal-body input[name="hol-scope"]')].map(x => x.value + (x.checked ? '*' : ''));
    P.scopeText = ((document.querySelector('#link-modal-body .hol-scope') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    doReassignHoliday(id);
    return offered;
  };
  P.del = async function (id, scope) { P.gesture(); P.scope = scope || 'block'; await deleteHoliday(id); await wait(10); P.scope = 'block'; };
  P.editDef = function (id, ch) {
    P.gesture(); editHolDef(id);
    (ch.remove || []).forEach(d => holdefRemoveDate(d));
    (ch.add || []).forEach(d => { document.getElementById('holdef-add-date').value = d; holdefAddDate(); });
    if (ch.name) document.getElementById('holdef-name').value = ch.name;
    submitHolDef();
  };
  // who is on IR call, per date, for one group: a Fri–Mon date reads its weekend record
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
  P.shifts = () => S.irShifts.map(s => `${s.physId}:${s.date}:${s.site}:${s.notes || ''}`).sort();
  P.audits = re => (S.auditLog || []).map(a => a.action || a.type || a.kind || '').filter(a => !re || re.test(a));
  // The IR mirror against the slot plan: every slot one holiday call, the winner's; nobody else's call on it;
  // no paired holiday-sync shift for a holder who is not on call; no "(Holiday)" call without an assignment.
  P.check = function () {
    const bad = [], plan = _holIRSlotPlan();
    plan.forEach(s => {
      const on = S.irCalls.filter(c => c.irGroup === s.pool && c.callType === s.callType && c.date === s.callDate);
      const want = `${s.winner.physId}:HOL`;
      const got = on.map(c => `${c.physId}:${_isHolidaySyncedCall(c) ? 'HOL' : 'REG'}`).join(',');
      if (got !== want) bad.push(`${s.key}: calendar ${got || '—'} vs plan ${want}`);
      if (s.callType === 'daily') s.holders.forEach(x => {
        if (x === s.winner) return;
        if (S.irShifts.some(sh => sh.physId === x.physId && sh.date === s.callDate && /holiday-sync/.test(sh.notes || ''))) bad.push(`${s.key}: paired shift for ${x.physId} (not on call)`);
      });
    });
    const backed = _holBackedCallIds(S.irCalls);
    S.irCalls.filter(c => _isHolidaySyncedCall(c) && !backed.has(c.id)).forEach(c => bad.push(`orphan holiday call ${c.physId} ${c.irGroup} ${c.callType} ${c.date}`));
    return bad;
  };
  return true;
}
const A1_INSTALL = `(${a1Install.toString()})()`;

async function bootA1(page, t) {
  t = t || [2026, 11, 4];
  await page.clock.setFixedTime(new Date(t[0], t[1], t[2], 12));
  await openApp(page, '/index.html?e2e=v144-a1');
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(A1_INSTALL);
}
const defY = (id, name, year, dates, extra) => Object.assign({ id, name, year, dates, drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' }, extra || {});
const rowsY = (base, name, year, dates, pid, grp) => dates.map((d, i) => ({ id: base + i, name, year, date: d, physId: pid, group: grp, sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' }));
const XM26 = ['2026-12-25', '2026-12-26', '2026-12-27'];        // Christmas Day 2026: Fri–Sun
const XM27 = ['2027-12-24', '2027-12-25', '2027-12-26'];          // Christmas Day 2027: Fri (observed) – Sun
const TG27 = ['2027-11-25', '2027-11-27', '2027-11-28'];          // Thanksgiving 2027: Thu + Sat–Sun

module.exports = { bootA1, defY, rowsY, XM26, XM27, TG27 };
