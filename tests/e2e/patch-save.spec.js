// Patch saves and the compact undo ring (rs-v149 speed work).
//
// A save sends rs_patch_practice_cas only what changed since the version the
// server last confirmed, with the sha256 of the full new text; the server
// rebuilds the text from the stored one and writes it only when the checksum
// matches. These tests run the REAL client against the helpers.js mock, whose
// rs_patch_practice_cas is a port of the SQL's text rebuild (patch-port.js),
// and check after every save that the stored text is byte-for-byte what a full
// save (JSON.stringify of the payload) would have stored.
//
// RS_PATCH_CASES_OUT=<file>: the random-edit tests also write every
// (stored text, patch, checksum, expected text) case they produced, one JSON per
// line, for tests/sql/patch-practice.mjs to replay against real Postgres.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');
const { installPatchPort } = require('./patch-port');
const { installSyncMock } = require('./sync-mock');

const CASES_OUT = process.env.RS_PATCH_CASES_OUT || '';

// ── Runs in the page ─────────────────────────────────────────────────────────
function installLib() {
  const P = window.__P = {};
  let seed = 1;
  P.seed = s => { seed = s >>> 0; };
  P.rand = () => {            // mulberry32
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  P.int = n => Math.floor(P.rand() * n);
  P.mock = () => window.__rsMockSupabase;
  P.log = () => P.mock().__saveLog;
  P.last = () => { const l = P.log(); return l[l.length - 1]; };
  P.rowObj = () => P.mock().__rows.find(r => String(r.id) === 'main') || null;
  P.row = () => { const r = P.rowObj(); return r ? r.data : null; };
  // What a full save of the current state stores (JSON.stringify of the payload), with the stored savedAt.
  P.fullText = () => {
    const st = JSON.parse(P.row()).savedAt;
    return JSON.stringify(Object.assign(_buildPersistedPayload('online'),
      { users: USERS, savedAt: st, _originTab: _TAB_ID, _schemaVersion: _SCHEMA_VERSION }));
  };
  P.storedIsFull = () => P.row() === P.fullText();
  P.save = async () => {
    clearTimeout(_saveTimeout);
    for (let i = 0; i < 300 && _isSaving; i++) await new Promise(r => setTimeout(r, 10));
    const n0 = P.log().length;
    const ok = await _pushToSupabase();
    clearTimeout(_saveTimeout);
    return { ok, calls: P.log().slice(n0).map(e => ({ fn: e.fn, result: e.result, bytes: e.bytes, kinds: e.kinds })) };
  };
  P.edit = fn => { fn(); triggerSave(); };
  // The save watchdog at 3 s instead of 30 s (only its own timer), so a hung save can be tested quickly.
  P.fastWatchdog = () => {
    const st = window.setTimeout;
    window.setTimeout = function (fn, ms, ...rest) {
      if (ms === 30000 && typeof fn === 'function' && String(fn).includes('watchdog timeout')) ms = 3000;
      return st.call(window, fn, ms, ...rest);
    };
  };
  // A synthetic practice: ~680 KB with nDr = 2,000; ~3 MB with nDr = 18,000 (the
  // 2027 DR schedule) — everything but the DR shifts stays the 2,000 size.
  P.build = (nDr, o = {}) => {
    const base = Math.min(nDr, 2000);
    _isRestoring = true;
    const sites = ['Alpha Hospital', 'Beta Medical Center', 'Gamma Clinic', 'At Home / Remote'];
    const subs = ['Neuroradiology', 'Body MRI', 'Chest', 'MSK', 'Breast Imaging'];
    const nPhys = o.phys || 60;
    const day = k => new Date(Date.UTC(2027, 0, 1) + k * 86400000).toISOString().slice(0, 10);
    S.sites = sites.map((name, i) => ({ name, irGroup: i === 0 ? 'North' : i === 1 ? 'South' : null, irAnchors: [], irFillins: [] }));
    S.physicians = Array.from({ length: nPhys }, (_, i) => ({ id: 2000 + i, first: 'First' + i, last: 'Doc' + i, degree: 'MD',
      role: i % 5 ? 'DR' : 'IR', drFte: i % 5 ? 1 : 0, irFte: i % 5 ? 0 : 1, drSubs: [subs[i % 5]], irSubs: [], irGroup: i % 5 ? null : (i % 2 ? 'North' : 'South'),
      address: (100 + i) + ' Main St', email: 'doc' + i + '@example.test', phone: '555-01' + String(i).padStart(2, '0'),
      shiftElig: { s1: true, s2: i % 2 === 0, s3: false, home: true, wknd: true, wkndSwingOnly: false }, allowedSites: sites.slice(0, 3),
      siteRules: [], irCallBlackouts: [], dayConditions: [], tbRules: [], callDayRules: [], siteSeqRules: [] }));
    let id = 100000;
    const pid = i => 2000 + (i * 7) % nPhys;
    S.drShifts = [];
    for (let i = 0; i < nDr; i++) S.drShifts.push({ id: id++, physId: pid(i), date: day(Math.floor(i / 50)), shift: ['1st', '2nd', '3rd', 'Home'][i % 4],
      site: sites[i % 4], sub: subs[i % 5], notes: i % 9 ? 'Auto' : 'Swap with Dr. Lee — "covering"', autoHome: false, slotLabel: '' });
    const nIr = Math.max(20, Math.round(base / 7));
    S.irShifts = Array.from({ length: nIr }, (_, i) => ({ id: id++, physId: pid(i * 5), date: day(i % 365), shift: '1st', site: sites[i % 2], sub: '', notes: '', irGroup: i % 2 ? 'South' : 'North' }));
    S.irCalls = Array.from({ length: nIr }, (_, i) => ({ id: id++, physId: pid(i * 5), date: day(i % 365), callType: i % 7 ? 'daily' : 'weekend', irGroup: i % 2 ? 'South' : 'North', site: '', notes: '' }));
    S.weekendCalls = Array.from({ length: 104 }, (_, i) => ({ id: id++, physId: pid(i), satDate: day(i * 7), sunDate: day(i * 7 + 1), sub: '', site: sites[0], ctype: 'weekend', wshift: 'day', notes: '' }));
    S.vacations = Array.from({ length: 40 }, (_, i) => ({ id: id++, physId: pid(i), type: i % 3 ? 'Vacation' : 'CME', start: day(i * 9), end: day(i * 9 + 4), notes: 'v' + i }));
    S.holidays = []; S.holidayDefs = [];   // none: the holiday re-sync inside every load would make writes of its own
    S.auditLog = Array.from({ length: 100 }, (_, i) => ({ ts: new Date(Date.UTC(2026, 10, 1) + i * 60000).toISOString(), who: 'admin@example.test', whoId: 'u-1', role: 'admin', action: 'shift.edit', detail: { id: 100000 + i } }));
    S.chatMessages = Array.from({ length: Math.round(base / 10) }, (_, i) => ({ id: 'm' + i, from: pid(i), text: 'Message ' + i + ' ✓ ünïcödé', ts: new Date(Date.UTC(2026, 9, 1) + i * 3600000).toISOString() }));
    S.cellNotes = {}; for (let i = 0; i < 60; i++) S.cellNotes[day(i * 3)] = 'Note ' + i;
    S.siteSlots = {}; for (let i = 0; i < Math.round(base / 4); i++) S.siteSlots[sites[i % 3] + '|' + (i % 7) + '|' + day(i % 300)] = 1 + (i % 3);
    S.lockedMonths = ['2026-11', '2026-12'];
    S.timeLogOptions = [{ id: 'opt-1', label: 'Tumor board', users: [], active: true }];
    S.timeLogEntries = Array.from({ length: Math.round(base * 0.6) }, (_, i) => ({ id: 'tl' + i, physId: pid(i), optionId: 'opt-1', hours: 1 + (i % 4) / 2, date: day(i % 365), note: i % 5 ? '' : 'Conference', by: 'u-1', ts: new Date(Date.UTC(2026, 6, 1) + i * 1800000).toISOString() }));
    S.driveTimes = {}; S.physicians.forEach(p => { S.driveTimes[p.id] = { [sites[0]]: 20 + p.id % 30, [sites[1]]: 35 + p.id % 25, [sites[2]]: 15 + p.id % 40 }; });
    S.nextId = id + 10;
    _isRestoring = false;
    if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  };
  // A random edit of the kinds the app makes.
  P.randomEdit = () => {
    const pick = a => a[P.int(a.length)];
    const arrays = ['drShifts', 'drShifts', 'drShifts', 'irCalls', 'irShifts', 'vacations', 'physicians', 'weekendCalls', 'chatMessages'];
    const what = [];
    const n = 1 + P.int(4);
    for (let e = 0; e < n; e++) {
      const k = pick(arrays), arr = S[k];
      const r = P.rand();
      if (r < 0.45 && arr.length) { const x = arr[P.int(arr.length)]; x.notes = 'edit ' + P.int(1e6) + (P.rand() < 0.2 ? ' "q" \\ \n é 😀' : ''); what.push(k + ':edit'); }
      else if (r < 0.65) { arr.push(Object.assign({}, arr[0] || {}, { id: (typeof (arr[0] || {}).id === 'string' ? 'n' : 0) + S.nextId++, notes: 'added' })); what.push(k + ':add'); }
      else if (r < 0.8 && arr.length > 5) { arr.splice(P.int(arr.length), 1); what.push(k + ':del'); }
      else if (r < 0.85 && arr.length > 5) { arr.splice(1 + P.int(arr.length - 2), 0, Object.assign({}, arr[0], { id: S.nextId++ })); what.push(k + ':insert-middle'); }
      else if (r < 0.88) { S.vacations.sort((a, b) => (a.start < b.start ? 1 : -1)); what.push('vacations:reorder'); }
      else if (r < 0.94) { Array.prototype.push.call(S.auditLog, { ts: new Date().toISOString(), who: 'admin@example.test', whoId: 'u-1', role: 'admin', action: 'random.edit', detail: { n: P.int(1e6) } }); while (S.auditLog.length > 100) Array.prototype.shift.call(S.auditLog); what.push('auditLog:append'); }
      else if (r < 0.97) { S.cellNotes[new Date(Date.UTC(2027, 5, 1 + P.int(28))).toISOString().slice(0, 10)] = 'n' + P.int(1e6); what.push('cellNotes'); }
      else { S.cfg.wdMax = 10 + P.int(20); what.push('cfg'); }
    }
    triggerSave();
    return what;
  };
}

async function setup(page, opts = {}) {
  await openApp(page);
  await page.evaluate(() => { window.__realPull = _pullFromSupabase; });   // the real pull, against the mock tables
  await launchSyntheticUser(page, 'superuser', { patchMissing: !!opts.patchMissing });
  await page.evaluate(installLib);
  await page.evaluate(`window.__jsonbText = (${jsonbTextFn.toString()})()`);   // a string: the page's CSP forbids eval
  await page.evaluate(() => { window.confirm = () => true; window.alert = () => {}; });
}

// In the page: a row written in jsonb text form (what v_blob::text stores):
// keys sorted by length then bytes, ", " and ": " separators.
function jsonbTextFn() {
  return function jsonbText(v) {
    if (Array.isArray(v)) return '[' + v.map(jsonbText).join(', ') + ']';
    if (v && typeof v === 'object') {
      const ks = Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
      return '{' + ks.map(k => JSON.stringify(k) + ': ' + jsonbText(v[k])).join(', ') + '}';
    }
    return JSON.stringify(v);
  };
}

test('a one-record edit is sent as a small patch, and the stored text equals what a full save stores', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const P = window.__P;
    P.build(2000);
    const first = await P.save();                                   // no row yet: a full save inserts it
    P.edit(() => { S.drShifts[1234].notes = 'Swap with Dr. Park'; });
    const second = await P.save();
    return { first, second, same: P.storedIsFull(), full: P.row().length, stats: rsPatchStats() };
  });
  expect(r.first.calls).toEqual([expect.objectContaining({ fn: 'full', result: 'ok' })]);
  expect(r.second.ok).toBe(true);
  expect(r.second.calls).toEqual([expect.objectContaining({ fn: 'patch', result: 'ok' })]);
  expect(r.second.calls[0].kinds.filter(k => !/^auditLog:/.test(k))).toEqual(['drShifts:a(p1,d0,+0)', 'savedAt:set']);
  expect(r.second.calls[0].bytes).toBeLessThan(600);
  expect(r.full).toBeGreaterThan(600000);
  expect(r.same).toBe(true);
  expect(r.stats).toMatchObject({ off: null, indexed: true });
  expect(r.stats.n).toMatchObject({ patch: 1, mismatch: 0, error: 0 });
});

test('adding, deleting and inserting records patches by id; a reorder or duplicate ids send that key whole', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const P = window.__P, out = {};
    P.build(2000);
    await P.save();
    const step = async (label, fn) => { P.edit(fn); const s = await P.save(); out[label] = { calls: s.calls, same: P.storedIsFull() }; };
    await step('addDelEdit', () => {
      S.drShifts.push({ id: S.nextId++, physId: 2001, date: '2027-12-31', shift: '1st', site: 'Alpha Hospital', sub: 'Chest', notes: 'new', autoHome: false, slotLabel: '' });
      S.drShifts.splice(700, 1);
      S.drShifts[10].notes = 'changed';
    });
    await step('reorder', () => { S.vacations.reverse(); });
    await step('insertMiddle', () => { S.vacations.splice(5, 0, { id: 'v-new', physId: 2002, type: 'CME', start: '2027-06-01', end: '2027-06-02', notes: '' }); });
    await step('duplicateIds', () => { S.vacations[7].id = S.vacations[3].id; });
    await step('appendWithDuplicateId', () => { S.vacations.push(Object.assign({}, S.vacations[3])); });   // ids no longer unique: appended by position
    await step('notRecords', () => { S.lockedMonths.push('2027-01'); });
    await step('emptied', () => { S.weekendCalls = []; });
    await step('auditAppend', () => { Array.prototype.push.call(S.auditLog, { ts: 'x', who: 'a', action: 'b' }); Array.prototype.shift.call(S.auditLog); });
    return out;
  });
  const kinds = label => r[label].calls.map(c => c.fn + ':' + c.result + ':' + (c.kinds || []).filter(k => label === 'auditAppend' || !/^auditLog:/.test(k)).join('|'));
  expect(kinds('addDelEdit')).toEqual(['patch:ok:drShifts:a(p1,d1,+1)|nextId:set|savedAt:set']);
  expect(kinds('reorder')).toEqual(['patch:ok:vacations:set|savedAt:set']);
  expect(kinds('insertMiddle')).toEqual(['patch:ok:vacations:a(p0,d0,+0,i1)|savedAt:set']);          // placed after its neighbour's id
  expect(kinds('duplicateIds')).toEqual(['patch:ok:vacations:set|savedAt:set']);
  expect(kinds('appendWithDuplicateId')).toEqual(['patch:ok:vacations:a(p0,d0,+1)|savedAt:set']);
  expect(kinds('notRecords')).toEqual(['patch:ok:lockedMonths:set|savedAt:set']);                  // three short strings: whole is smaller
  expect(kinds('emptied')).toEqual(['patch:ok:weekendCalls:set|savedAt:set']);
  expect(kinds('auditAppend')).toEqual(['patch:ok:auditLog:a(p0,d0,+1,t1)|savedAt:set']);
  for (const k of Object.keys(r)) expect(r[k].same, k).toBe(true);
});

test('a key the server row lacks is appended and a key it has that the client dropped is removed; a key out of order means a full save', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const P = window.__P, out = {};
    P.build(2000);
    await P.save();
    _pullFromSupabase = window.__realPull;
    // Another device wrote the row without _schemaVersion and with a key this version does not know.
    const load = (mutateKeys) => {
      const row = P.rowObj(), d = JSON.parse(row.data), o = {};
      const ms = Date.parse(d.savedAt) + 5000;
      d.savedAt = new Date(ms).toISOString(); d._originTab = 'other-device';
      mutateKeys(d, o);
      row.data = JSON.stringify(o); row.saved_at = d.savedAt;
    };
    load((d, o) => { for (const k of Object.keys(d)) { if (k === '_schemaVersion') continue; o[k] = d[k]; if (k === 'cfg') o.legacyNote = 'from an older version'; } });
    _applyRemoteData(await _pullFromSupabase());
    P.edit(() => { S.drShifts[5].notes = 'after the load'; });
    out.newKey = { calls: (await P.save()).calls, same: P.storedIsFull() };
    // A row missing a key in the MIDDLE: the server cannot put it back in place → full save, no patch attempt.
    load((d, o) => { for (const k of Object.keys(d)) { if (k === 'cellNotes') continue; o[k] = d[k]; } });
    _applyRemoteData(await _pullFromSupabase());
    P.edit(() => { S.drShifts[6].notes = 'after the second load'; });
    out.middleKey = { calls: (await P.save()).calls, same: P.storedIsFull() };
    P.edit(() => { S.drShifts[7].notes = 'and then a patch again'; });
    out.after = { calls: (await P.save()).calls, same: P.storedIsFull() };
    return out;
  });
  expect(r.newKey.calls.map(c => c.fn + ':' + c.result)).toEqual(['patch:ok']);
  expect(r.newKey.calls[0].kinds).toEqual(expect.arrayContaining(['drShifts:a(p1,d0,+0)', 'savedAt:set', '_originTab:set', '_schemaVersion:set', 'legacyNote:del']));
  expect(r.newKey.calls[0].kinds.slice(-2)).toEqual(['_schemaVersion:set', 'legacyNote:del']);   // the new key last, then the removal
  expect(r.newKey.same).toBe(true);
  expect(r.middleKey.calls.map(c => c.fn + ':' + c.result)).toEqual(['full:ok']);
  expect(r.middleKey.same).toBe(true);
  expect(r.after.calls.map(c => c.fn + ':' + c.result)).toEqual(['patch:ok']);
  expect(r.after.same).toBe(true);
});

test('without the function on the server, saves are full and quiet for the rest of the session', async ({ page }) => {
  await setup(page, { patchMissing: true });
  const r = await page.evaluate(async () => {
    const P = window.__P;
    let toasts = 0; const realToast = _toast; _toast = function () { toasts++; return realToast.apply(this, arguments); };
    P.build(2000);
    const s1 = await P.save();
    P.edit(() => { S.drShifts[3].notes = 'one'; });
    const s2 = await P.save();
    const same2 = P.storedIsFull();
    P.edit(() => { S.drShifts[4].notes = 'two'; });
    const s3 = await P.save();
    const out = { s1: s1.calls, s2: s2.calls, s3: s3.calls, ok: [s1.ok, s2.ok, s3.ok], same2, same3: P.storedIsFull(), toasts,
      banner: !!document.getElementById('rs-conflict-banner'), conflict: _saveConflict, unsaved: _hasUnsavedChanges,
      indicator: (document.getElementById('save-indicator') || {}).textContent || '', stats: rsPatchStats(),
      notes: rsSyncLog().map(n => n.k).filter(k => /^patch\./.test(k)) };
    // An update from another device: with patches off, the tab keeps no copy of the row text for an index.
    _pullFromSupabase = window.__realPull;
    const row = P.rowObj(), d = JSON.parse(row.data);
    d.savedAt = new Date(Date.parse(d.savedAt) + 3000).toISOString(); d._originTab = 'other-device'; d.drShifts[5].notes = 'other';
    row.data = JSON.stringify(d); row.saved_at = d.savedAt;
    _applyRemoteData(await _pullFromSupabase());
    out.afterLoad = { notes: S.drShifts[5].notes, stats: rsPatchStats() };
    return out;
  });
  expect(r.ok).toEqual([true, true, true]);
  expect(r.s1.map(c => c.fn)).toEqual(['full']);
  expect(r.s2.map(c => c.fn + ':' + c.result)).toEqual(['patch:missing-fn', 'full:ok']);
  expect(r.s3.map(c => c.fn + ':' + c.result)).toEqual(['full:ok']);           // no second attempt this session
  expect(r.same2).toBe(true);
  expect(r.same3).toBe(true);
  expect(r.toasts).toBe(0);
  expect(r.banner).toBe(false);
  expect(r.conflict).toBe(null);
  expect(r.unsaved).toBe(false);
  expect(r.indicator).not.toMatch(/⚠|fail|conflict/i);
  expect(r.stats.off).toBe('missing');
  expect(r.notes).toEqual(['patch.unavailable']);
  expect(r.stats).toMatchObject({ indexed: false, pending: false });
  expect(r.afterLoad.notes).toBe('other');
  expect(r.afterLoad.stats).toMatchObject({ indexed: false, pending: false });
});

test('a checksum mismatch falls back to one full save, which heals the row', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const jsonbText = window.__jsonbText;
    const P = window.__P, out = {};
    P.build(2000);
    await P.save();
    P.edit(() => { S.drShifts[11].notes = 'a'; });
    out.before = (await P.save()).calls;
    // A server-side rewrite this tab was not told about: same version stamp, jsonb text format.
    const row = P.rowObj();
    row.data = jsonbText(JSON.parse(row.data));
    P.edit(() => { S.drShifts[12].notes = 'b'; });
    const s = await P.save();
    out.mismatch = { ok: s.ok, calls: s.calls, same: P.storedIsFull() };
    P.edit(() => { S.drShifts[13].notes = 'c'; });
    out.after = { calls: (await P.save()).calls, same: P.storedIsFull() };
    out.stats = rsPatchStats();
    out.banner = !!document.getElementById('rs-conflict-banner');
    return out;
  });
  expect(r.before.map(c => c.fn + ':' + c.result)).toEqual(['patch:ok']);
  expect(r.mismatch.ok).toBe(true);
  expect(r.mismatch.calls.map(c => c.fn + ':' + c.result)).toEqual(['patch:mismatch', 'full:ok']);
  expect(r.mismatch.same).toBe(true);
  expect(r.after.calls.map(c => c.fn + ':' + c.result)).toEqual(['patch:ok']);
  expect(r.after.same).toBe(true);
  expect(r.stats.off).toBe(null);
  expect(r.stats.n.mismatch).toBe(1);
  expect(r.banner).toBe(false);
});

test('a conflict on a patch save shows today\'s banner, keeps the edit, and "Load latest" recovers', async ({ page }) => {
  await setup(page);
  await page.evaluate(async () => {
    const P = window.__P;
    P.build(2000);
    await P.save();
    P.edit(() => { S.drShifts[20].notes = 'first'; });
    await P.save();
    _pullFromSupabase = window.__realPull;
    // Another device saves; this tab does not hear about it.
    const row = P.rowObj(), d = JSON.parse(row.data);
    d.drShifts[21].notes = 'from the other device'; d.savedAt = new Date(Date.parse(d.savedAt) + 4000).toISOString(); d._originTab = 'other-device';
    row.data = JSON.stringify(d); row.saved_at = d.savedAt;
  });
  await page.mouse.click(5, 5);
  await page.keyboard.press('Shift');                                 // a person's edit (trusted input first)
  const r = await page.evaluate(async () => {
    const P = window.__P;
    P.edit(() => { S.drShifts[22].notes = 'mine, not uploaded'; });
    const s = await P.save();
    return { ok: s.ok, calls: s.calls, conflict: _saveConflict && { auto: _saveConflict.auto }, mine: S.drShifts[22].notes,
      server: JSON.parse(P.row()).drShifts[21].notes };
  });
  expect(r.ok).toBe(false);
  expect(r.calls.map(c => c.fn + ':' + c.result)).toEqual(['patch:conflict']);   // no full save over the other device
  expect(r.conflict).toEqual({ auto: false });
  expect(r.mine).toBe('mine, not uploaded');
  expect(r.server).toBe('from the other device');
  await expect(page.locator('#rs-conflict-banner')).toBeVisible();
  await page.locator('#rs-conflict-load').click();
  await expect(page.locator('#rs-conflict-banner')).toHaveCount(0);
  const after = await page.evaluate(async () => {
    const P = window.__P;
    const loaded = S.drShifts[21].notes;
    P.edit(() => { S.drShifts[23].notes = 'after loading the latest'; });
    const s = await P.save();
    return { loaded, calls: s.calls, same: P.storedIsFull() };
  });
  expect(after.loaded).toBe('from the other device');
  expect(after.calls.map(c => c.fn + ':' + c.result)).toEqual(['patch:ok']);
  expect(after.same).toBe(true);
});

test('undo and redo after patch saves restore exactly, share unchanged texts, and save as patches', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const P = window.__P, out = { steps: [] };
    P.build(2000);
    await P.save();
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0; _undoBaseline();
    const KEYS = _UNDO_SNAP_KEYS;
    const state = () => JSON.stringify(KEYS.map(k => S[k]));
    const snapState = snap => JSON.stringify(KEYS.map(k => snap[k]));
    const edits = [
      () => { S.drShifts[100].notes = 'A'; },
      () => { S.drShifts.push({ id: S.nextId++, physId: 2003, date: '2027-03-03', shift: '2nd', site: 'Beta Medical Center', sub: 'MSK', notes: 'B', autoHome: false, slotLabel: '' }); },
      () => { S.vacations.splice(4, 1); S.physicians[2].phone = '555-9999'; },
    ];
    const states = [state()];
    for (const e of edits) { _undoLastSnapAt = 0; P.edit(e); states.push(state()); out.steps.push((await P.save()).calls); }
    out.compact = _undoStack.every(e => !!e.snap._parts);
    out.shared = _undoStack[1].snap._parts.irCalls === _undoStack[2].snap._parts.irCalls
      && _undoStack[1].snap._parts.drShifts.ids === _undoStack[0].snap._parts.drShifts.ids;
    out.readable = Array.isArray(_undoStack[1].snap.drShifts) && _undoStack[1].snap.drShifts.length === 2000;
    // Undo: S becomes exactly the popped entry's state; Redo: exactly the state before the Undo.
    out.undo = [];
    for (let i = 0; i < 3; i++) {
      const before = state(), expectState = snapState(_undoStack[_undoStack.length - 1].snap);
      undoLastEdit();
      const s = await P.save();
      out.undo.push({ exact: state() === expectState, calls: s.calls.map(c => c.fn + ':' + c.result), same: P.storedIsFull(), redoTop: snapState(_redoStack[_redoStack.length - 1].snap) === before });
    }
    out.redo = [];
    for (let i = 0; i < 3; i++) {
      const expectState = snapState(_redoStack[_redoStack.length - 1].snap);
      redoLastEdit();
      const s = await P.save();
      out.redo.push({ exact: state() === expectState, calls: s.calls.map(c => c.fn + ':' + c.result), same: P.storedIsFull() });
    }
    out.backAtEnd = state() === states[3];
    out.wrapped = typeof S.drShifts.push === 'function' && S.drShifts.push !== Array.prototype.push;
    return out;
  });
  expect(r.steps.map(s => s.map(c => c.fn + ':' + c.result))).toEqual([['patch:ok'], ['patch:ok'], ['patch:ok']]);
  expect(r.compact).toBe(true);
  expect(r.shared).toBe(true);
  expect(r.readable).toBe(true);
  for (const u of r.undo) { expect(u.exact).toBe(true); expect(u.redoTop).toBe(true); expect(u.same).toBe(true); expect(u.calls).toEqual(['patch:ok']); }
  for (const u of r.redo) { expect(u.exact).toBe(true); expect(u.same).toBe(true); expect(u.calls).toEqual(['patch:ok']); }
  expect(r.backAtEnd).toBe(true);
  expect(r.wrapped).toBe(true);
});

test('after a load the next save is a patch on top of the loaded version; a row in jsonb text form gets one full save first', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const jsonbText = window.__jsonbText;
    const P = window.__P, out = {};
    P.build(2000);
    await P.save();
    _pullFromSupabase = window.__realPull;
    const remoteWrite = (fmt) => {
      const row = P.rowObj(), d = JSON.parse(row.data);
      d.drShifts[30].notes = 'other device ' + fmt; d.savedAt = new Date(Date.parse(d.savedAt) + 3000).toISOString(); d._originTab = 'other-device';
      row.data = fmt === 'jsonb' ? jsonbText(d) : JSON.stringify(d); row.saved_at = d.savedAt;
    };
    remoteWrite('client');
    _applyRemoteData(await _pullFromSupabase());                       // as the poll / realtime / boot do
    out.loaded = S.drShifts[30].notes;
    P.edit(() => { S.drShifts[31].notes = 'mine'; });
    out.afterLoad = { calls: (await P.save()).calls.map(c => c.fn + ':' + c.result), same: P.storedIsFull() };
    remoteWrite('jsonb');
    _applyRemoteData(await _pullFromSupabase());
    out.loaded2 = S.drShifts[30].notes;
    P.edit(() => { S.drShifts[32].notes = 'mine again'; });
    out.afterJsonb = { calls: (await P.save()).calls.map(c => c.fn + ':' + c.result), same: P.storedIsFull() };
    P.edit(() => { S.drShifts[33].notes = 'and again'; });
    out.next = { calls: (await P.save()).calls.map(c => c.fn + ':' + c.result), same: P.storedIsFull() };
    out.notes = rsSyncLog().map(n => n.k).filter(k => /^patch\./.test(k));
    return out;
  });
  expect(r.loaded).toBe('other device client');
  expect(r.afterLoad).toEqual({ calls: ['patch:ok'], same: true });
  expect(r.loaded2).toBe('other device jsonb');
  expect(r.afterJsonb).toEqual({ calls: ['full:ok'], same: true });          // no patch attempt on a foreign-format row
  expect(r.next).toEqual({ calls: ['patch:ok'], same: true });
  expect(r.notes).toEqual(['patch.index.foreign']);
});

test('two tabs: each saves a patch on top of the other\'s save, received over the tab channel or realtime', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  await context.route(url => !url.href.startsWith(baseURL), route => route.abort());
  const openTab = async () => {
    const page = await context.newPage();
    await page.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
    await page.goto('/index.html?e2e=patch', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.launchApp === 'function' && typeof _pushToSupabase === 'function');
    await installPatchPort(page);
    await page.evaluate(installSyncMock);
    return page;
  };
  const A = await openTab();
  await A.evaluate(installLib);
  await A.evaluate(() => {
    window.__P.build(2000);
    const ms = Date.now() - 60000;
    const payload = Object.assign(_buildPersistedPayload('online'),
      { users: USERS, savedAt: new Date(ms).toISOString(), _originTab: 'seed', _schemaVersion: _SCHEMA_VERSION });
    window.__mockSeed('main', JSON.stringify(payload), ms);
  });
  const B = await openTab();
  const launch = page => page.evaluate(async () => {
    const base = (USERS || []).find(u => u.role === 'superuser') || (USERS || [])[0] || { id: 'e2e-user', email: 'e2e@example.com', first: 'E2E', last: 'User' };
    CU = { ...base, role: 'superuser', first: base.first || 'E2E', last: base.last || 'User', practiceId: 'main' };
    _ROW_ID = 'main'; _PRACTICE_ID = 'main'; _PRACTICES = [{ id: 'main', name: 'E2E Practice' }];
    launchApp._running = false;
    await launchApp();
  });
  const stat = page => page.evaluate(() => ({ ...window.__mockStats, unsaved: !!_hasUnsavedChanges, banner: !!document.getElementById('rs-conflict-banner'),
    marks: Object.keys(S.cellNotes || {}).filter(k => k.indexOf('__e2e') === 0).sort().join(','), patch: rsPatchStats() }));
  const serverMarks = page => page.evaluate(() => Object.keys(window.__mockRow('main').data.cellNotes || {}).filter(k => k.indexOf('__e2e') === 0).sort().join(','));
  const sameAsServer = page => page.evaluate(() => {
    const row = JSON.parse(localStorage.getItem('__mock.radscheduler.main'));
    const d = JSON.parse(row.data);
    return row.data === JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users: USERS, savedAt: d.savedAt, _originTab: d._originTab, _schemaVersion: _SCHEMA_VERSION }));
  });
  const edit = async (page, mark) => {
    await page.mouse.click(5, 5);
    await page.keyboard.press('Shift');
    await page.evaluate(m => { S.cellNotes['__e2e' + m] = 'x'; S.drShifts[m.charCodeAt(0) % 50].notes = 'tab ' + m; triggerSave(); }, mark);
  };

  await launch(A);
  await A.waitForTimeout(1200);
  await launch(B);
  await A.waitForTimeout(3500);
  const a0 = await stat(A), b0 = await stat(B);
  expect(a0.cas + b0.cas).toBe(0);                                     // opening saves nothing

  await edit(A, 'A');                                                   // the leader saves; the follower hears it over the tab channel
  await expect.poll(() => serverMarks(A), { timeout: 8000 }).toBe('__e2eA');
  await expect.poll(async () => (await stat(B)).marks, { timeout: 8000 }).toBe('__e2eA');
  await edit(B, 'B');                                                   // the follower patches on top of it
  await expect.poll(() => serverMarks(A), { timeout: 8000 }).toBe('__e2eA,__e2eB');
  expect(await sameAsServer(B)).toBe(true);
  await expect.poll(async () => (await stat(A)).marks, { timeout: 8000 }).toBe('__e2eA,__e2eB');
  await B.waitForTimeout(4000);
  await edit(A, 'C');                                                   // and the realtime-fed leader patches on top of that
  await expect.poll(() => serverMarks(A), { timeout: 8000 }).toBe('__e2eA,__e2eB,__e2eC');
  expect(await sameAsServer(A)).toBe(true);
  await expect.poll(async () => (await stat(B)).marks, { timeout: 8000 }).toBe('__e2eA,__e2eB,__e2eC');

  const a1 = await stat(A), b1 = await stat(B);
  expect(a1.casConflict + b1.casConflict).toBe(0);
  expect(a1.banner || b1.banner).toBe(false);
  expect(a1.unsaved || b1.unsaved).toBe(false);
  // Every save was a patch: 3 saves, 3 patches, all written, no full save, no mismatch.
  expect((a1.patchOk || 0) + (b1.patchOk || 0)).toBe(3);
  expect(a1.cas + b1.cas).toBe(3);
  expect((a1.patchMismatch || 0) + (b1.patchMismatch || 0)).toBe(0);
  expect(a1.patch.n.patch).toBe(2);
  expect(b1.patch.n.patch).toBe(1);
  await context.close();
});

test('undoing the deletion of one DR shift, or of many, is saved as a small patch that puts them back in place', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const P = window.__P, out = {};
    P.build(2000);
    await P.save();
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0; _undoBaseline();
    out.full = P.row().length;
    const kinds = s => s.calls.map(c => c.fn + ':' + c.result + ':' + (c.kinds || []).filter(k => !/^auditLog:/.test(k)).join('|'));
    // One shift deleted, then the deletion undone.
    _undoLastSnapAt = 0; P.edit(() => { S.drShifts.splice(700, 1); });
    out.del = kinds(await P.save());
    undoLastEdit(); undoLastEdit();                     // the first steps back to the entry the delete itself made
    out.restored = S.drShifts.length;
    let s = await P.save();
    out.undo = { kinds: kinds(s), bytes: s.calls[0].bytes, same: P.storedIsFull() };
    // 41 shifts across the year deleted at once (Clear Filtered: one filter, one save), then undone.
    _undoStack = []; _redoStack = []; _undoLastSnapAt = 0; _undoBaseline();
    _undoLastSnapAt = 0; P.edit(() => { S.drShifts = S.drShifts.filter((_, i) => i % 49 !== 7); });
    out.delMany = kinds(await P.save());
    undoLastEdit(); undoLastEdit();
    out.restoredMany = S.drShifts.length;
    s = await P.save();
    out.undoMany = { kinds: kinds(s), bytes: s.calls[0].bytes, same: P.storedIsFull() };
    return out;
  });
  expect(r.full).toBeGreaterThan(600_000);
  expect(r.del).toEqual(['patch:ok:drShifts:a(p0,d1,+0)|savedAt:set']);
  expect(r.restored).toBe(2000);
  expect(r.undo.kinds).toEqual(['patch:ok:drShifts:a(p0,d0,+0,i1)|savedAt:set']);
  expect(r.undo.bytes).toBeLessThan(1_000);
  expect(r.undo.same).toBe(true);
  expect(r.delMany).toEqual(['patch:ok:drShifts:a(p0,d41,+0)|savedAt:set']);
  expect(r.restoredMany).toBe(2000);
  expect(r.undoMany.kinds).toEqual(['patch:ok:drShifts:a(p0,d0,+0,i41)|savedAt:set']);
  expect(r.undoMany.bytes).toBeLessThan(15_000);
  expect(r.undoMany.same).toBe(true);
});

// The save watchdog gives up on a push after 30 s (3 s here) and starts a newer one. The old
// push's request may still finish later; it must then send nothing more.
async function hungSaveRun(page, { hangMs, firstAnswer, slowMs }) {
  await setup(page);
  await page.evaluate(async ({ hangMs, firstAnswer, slowMs }) => {
    const P = window.__P;
    P.build(2000);
    await P.save();                                              // the row exists; this tab indexes its version
    _pullFromSupabase = window.__realPull;
    P.fastWatchdog();
    const mock = P.mock(), real = mock.rpc.bind(mock);
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    window.__calls = [];
    let n = 0;
    mock.rpc = async (name, args) => {
      if (name !== 'rs_patch_practice_cas' && name !== 'rs_save_practice_cas') return real(name, args);
      const k = ++n, fn = name === 'rs_patch_practice_cas' ? 'patch' : 'full';
      if (k === 1) {                                             // the network hangs past the watchdog, then this answer arrives
        await sleep(hangMs);
        window.__calls.push(k + ':' + fn + ':' + firstAnswer);
        return firstAnswer === 'neterr'
          ? { data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }, status: 0 }
          : { data: { ok: false, mismatch: true }, error: null };
      }
      if (k === 2 && slowMs) await sleep(slowMs);                 // the watchdog's push: a slow network, then served
      const res = await real(name, args);
      window.__calls.push(k + ':' + fn + ':' + (res.data ? (res.data.ok ? 'ok' : res.data.conflict ? 'conflict' : 'other') : 'error'));
      return res;
    };
  }, { hangMs, firstAnswer, slowMs });
  await page.mouse.click(5, 5);
  await page.keyboard.press('Shift');                            // a person is editing
  await page.evaluate(() => { S.drShifts[1].notes = 'E1'; triggerSave(); });
  await page.waitForTimeout(2_500);                              // the debounced push starts and hangs
  await page.evaluate(() => { S.drShifts[2].notes = 'E2'; triggerSave(); });     // queued behind it
  await page.waitForTimeout(14_000);
  return page.evaluate(() => {
    const d = JSON.parse(window.__P.row());
    return { e1: d.drShifts[1].notes, e2: d.drShifts[2].notes, calls: window.__calls, same: window.__P.storedIsFull(),
      conflict: _saveConflict ? { auto: _saveConflict.auto } : null, banner: !!document.getElementById('rs-conflict-banner'),
      unsaved: _hasUnsavedChanges, notes: rsSyncLog().map(x => x.k).filter(k => /^patch\./.test(k)) };
  });
}

test('a save that hung past the save watchdog and then failed to reach the server is not resent: both edits are saved and no conflict banner appears', async ({ page }) => {
  test.setTimeout(60_000);
  // Push 1 hangs for 4.5 s; the watchdog (3 s) starts push 2 at 4 s, which is slow (1.5 s).
  const r = await hungSaveRun(page, { hangMs: 4_500, firstAnswer: 'neterr', slowMs: 1_500 });
  expect(r.e1).toBe('E1');
  expect(r.e2, JSON.stringify(r.calls)).toBe('E2');
  expect(r.calls.filter(c => /:full:/.test(c))).toEqual([]);     // no full save of the old state
  expect(r.calls[0]).toBe('1:patch:neterr');
  expect(r.calls[1]).toBe('2:patch:ok');
  expect(r.conflict).toBe(null);
  expect(r.banner).toBe(false);
  expect(r.unsaved).toBe(false);
  expect(r.same).toBe(true);
});

test('a save whose patch got a checksum mismatch after the save watchdog gave up on it sends no full save of the old state', async ({ page }) => {
  test.setTimeout(60_000);
  // The answer arrives at 3.5 s: the watchdog has given up on push 1, its retry has not started yet.
  const r = await hungSaveRun(page, { hangMs: 3_500, firstAnswer: 'mismatch', slowMs: 0 });
  expect(r.e1).toBe('E1');
  expect(r.e2, JSON.stringify(r.calls)).toBe('E2');
  expect(r.calls.filter(c => /:full:/.test(c))).toEqual([]);
  expect(r.calls[0]).toBe('1:patch:mismatch');
  expect(r.calls.slice(1).every(c => /:patch:ok$/.test(c)), JSON.stringify(r.calls)).toBe(true);
  expect(r.notes).toContain('patch.superseded');
  expect(r.conflict).toBe(null);
  expect(r.banner).toBe(false);
  expect(r.unsaved).toBe(false);
  expect(r.same).toBe(true);
});

test('failures a full save would meet too (offline, a server error on both) send one request and keep patches on; three patch failures where the full save works turn them off', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const P = window.__P, out = {};
    const calls = s => s.calls.map(c => c.fn + ':' + c.result);
    P.build(2000);
    await P.save();
    P.edit(() => { S.drShifts[1].notes = 'online'; });
    out.before = calls(await P.save());
    const mock = P.mock(), real = mock.rpc.bind(mock);
    const fail = (which, code) => {
      mock.rpc = async (name, args) => {
        const fn = name === 'rs_patch_practice_cas' ? 'patch' : name === 'rs_save_practice_cas' ? 'full' : null;
        if (fn && which.includes(fn)) {
          P.log().push({ fn, result: code || 'offline' });
          return code ? { data: null, error: { code, message: 'canceling statement due to statement timeout', details: null, hint: null }, status: 500 }
            : { data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }, status: 0 };
        }
        return real(name, args);
      };
    };
    // Offline for three attempts (what the 5 s / 10 s / 20 s backoff retries do), then back.
    fail(['patch', 'full']);
    P.edit(() => { S.drShifts[2].notes = 'edited while offline'; });
    out.offline = [];
    for (let i = 0; i < 3; i++) out.offline.push(calls(await P.save()));
    mock.rpc = real; _consecutiveSaveFails = 0;
    out.back = calls(await P.save());
    // A statement timeout on the patch and on the full save: not the patch's fault.
    fail(['patch', 'full'], '57014');
    P.edit(() => { S.drShifts[3].notes = 'server busy'; });
    out.busy = [];
    for (let i = 0; i < 3; i++) out.busy.push(calls(await P.save()));
    mock.rpc = real; _consecutiveSaveFails = 0;
    out.afterBusy = calls(await P.save());
    out.statsBusy = rsPatchStats();
    // The patch alone fails three times while full saves go through: full saves for the session.
    fail(['patch'], '57014');
    out.patchOnly = [];
    for (let i = 0; i < 3; i++) { P.edit(() => { S.drShifts[4 + i].notes = 'p' + i; }); out.patchOnly.push(calls(await P.save())); }
    mock.rpc = real;
    P.edit(() => { S.drShifts[9].notes = 'later'; });
    out.later = calls(await P.save());
    out.stats = rsPatchStats();
    out.same = P.storedIsFull();
    return out;
  });
  expect(r.before).toEqual(['patch:ok']);
  expect(r.offline).toEqual([['patch:offline'], ['patch:offline'], ['patch:offline']]);   // no second, larger request
  expect(r.back).toEqual(['patch:ok']);
  expect(r.busy).toEqual([['patch:57014', 'full:57014'], ['patch:57014', 'full:57014'], ['patch:57014', 'full:57014']]);
  expect(r.afterBusy).toEqual(['patch:ok']);
  expect(r.statsBusy.off).toBe(null);
  expect(r.patchOnly).toEqual([['patch:57014', 'full:ok'], ['patch:57014', 'full:ok'], ['patch:57014', 'full:ok']]);
  expect(r.later).toEqual(['full:ok']);
  expect(r.stats.off).toBe('failing');
  expect(r.stats).toMatchObject({ indexed: false, pending: false });
  expect(r.same).toBe(true);
});

test('a physician tab keeps no copy of the practice text after a load', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { window.__realPull = _pullFromSupabase; });
  await launchSyntheticUser(page, 'physician');
  const r = await page.evaluate(async () => {
    const mock = window.__rsMockSupabase;
    const d = Object.assign(_buildPersistedPayload('online'), { users: USERS, savedAt: new Date(Date.now() - 60000).toISOString(), _originTab: 'other', _schemaVersion: _SCHEMA_VERSION });
    d.cellNotes = { '2027-01-01': 'x'.repeat(500_000) };
    mock.__rows.push({ id: 'main', data: JSON.stringify(d), saved_at: d.savedAt });
    _pullFromSupabase = window.__realPull;
    triggerSave(); // a local physician-side refresh cannot create a practice-blob draft
    const dirty = _hasUnsavedChanges;
    const applied = _applyRemoteData(await _pullFromSupabase());
    const pushed = await _pushToSupabase();                  // a non-admin never pushes the blob
    return { admin: _isAdminOrSU(), dirty, applied, pushed, loaded: (S.cellNotes?.['2027-01-01'] || '').length, stats: rsPatchStats() };
  });
  expect(r.admin).toBe(false);
  expect(r.dirty).toBe(false);
  expect(r.applied).toBe(true);
  expect(r.pushed).toBe(false);
  expect(r.loaded).toBe(500_000);
  expect(r.stats).toMatchObject({ indexed: false, pending: false });
});

// The full save a push sends after its patch (the function's 404, an error, a
// mismatch) gets its own save-watchdog time (30 s; 3 s here). Counted from the
// patch's start, a full save still in the air when the watchdog fired
// committed the older state ahead of the watchdog's newer push: a conflict.
async function slowLinkRun(page, { lat, first }) {
  await page.evaluate(async ({ lat, first }) => {
    const P = window.__P;
    P.build(2000);
    await P.save();                                              // the row exists; this tab knows its version
    _pullFromSupabase = window.__realPull;
    P.fastWatchdog();
    const mock = P.mock(), real = mock.rpc.bind(mock);
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    window.__calls = [];
    let n = 0;
    const t0 = Date.now();
    mock.rpc = async (name, args) => {
      if (name !== 'rs_patch_practice_cas' && name !== 'rs_save_practice_cas') return real(name, args);
      const k = ++n, fn = name === 'rs_patch_practice_cas' ? 'patch' : 'full';
      const sent = Date.now() - t0;
      await sleep(lat[fn]);                                      // an upload: the server applies it at the end
      let res;
      if (k === 1 && first === '57014') res = { data: null, status: 500, error: { code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null } };
      else res = await real(name, args);
      window.__calls.push(k + ':' + fn + ':' + (res.error ? (res.error.code || 'err') : res.data ? (res.data.ok ? 'ok' : res.data.conflict ? 'conflict' : 'other') : 'null')
        + '@' + sent + '-' + (Date.now() - t0));
      return res;
    };
  }, { lat, first });
  await page.mouse.click(5, 5);
  await page.keyboard.press('Shift');                            // a person is editing
  await page.evaluate(() => { S.drShifts[1].notes = 'E1'; triggerSave(); });     // pushed after the 1.5 s debounce
  await page.waitForTimeout(2_500);
  await page.evaluate(() => { S.drShifts[2].notes = 'E2'; triggerSave(); });     // made while that push is in the air
  await page.waitForTimeout(16_000);
  return page.evaluate(() => {
    const d = JSON.parse(window.__P.row());
    return { e1: d.drShifts[1].notes, e2: d.drShifts[2].notes, calls: window.__calls, same: window.__P.storedIsFull(),
      conflict: _saveConflict ? { auto: _saveConflict.auto } : null, banner: !!document.getElementById('rs-conflict-banner'),
      unsaved: _hasUnsavedChanges };
  });
}

test('a patch that fails slowly, then a full save still in the air when the save watchdog would have fired, saves both edits without a conflict', async ({ page }) => {
  test.setTimeout(60_000);
  await setup(page);
  // The patch answers a statement timeout (57014) after 2.4 s; the full save takes 2.4 s; the watchdog is 3 s.
  const r = await slowLinkRun(page, { lat: { patch: 2_400, full: 2_400 }, first: '57014' });
  expect(r.e1).toBe('E1');
  expect(r.e2, JSON.stringify(r)).toBe('E2');
  expect(r.calls.map(c => c.replace(/@.*/, ''))).toEqual(['1:patch:57014', '2:full:ok', '3:patch:ok']);
  expect(r.conflict, JSON.stringify(r)).toBe(null);
  expect(r.banner).toBe(false);
  expect(r.unsaved).toBe(false);
  expect(r.same).toBe(true);
});

test('with the function missing, a first save whose 404 and full save together outlast the save watchdog saves both edits without a conflict', async ({ page }) => {
  test.setTimeout(60_000);
  await setup(page, { patchMissing: true });
  // The 404 comes after 1.8 s, the full save takes 2.6 s (together past the 3 s watchdog; each alone within it, as in rs-v148).
  const r = await slowLinkRun(page, { lat: { patch: 1_800, full: 2_600 } });
  expect(r.e1).toBe('E1');
  expect(r.e2, JSON.stringify(r)).toBe('E2');
  expect(r.calls.map(c => c.replace(/@.*/, ''))).toEqual(['1:patch:PGRST202', '2:full:ok', '3:full:ok']);
  expect(r.conflict, JSON.stringify(r)).toBe(null);
  expect(r.banner).toBe(false);
  expect(r.unsaved).toBe(false);
  expect(r.same).toBe(true);
});

// ── Random edit sequences; the cases feed tests/sql/patch-practice.mjs ────────
async function randomRun(page, { nDr, rounds, seed, record }) {
  await setup(page);
  return page.evaluate(async ({ nDr, rounds, seed, record }) => {
    const P = window.__P;
    P.seed(seed);
    P.build(nDr);
    window.__rsMockRecordCases = !!record;
    await P.save();
    const results = [];
    for (let i = 0; i < rounds; i++) {
      let remote = false;
      if (P.rand() < 0.15) {                     // another device saved; this tab loads it (nothing of its own pending)
        const row = P.rowObj(), d = JSON.parse(row.data);
        d.savedAt = new Date(Date.parse(d.savedAt) + 1000).toISOString(); d._originTab = 'other-device'; d.drShifts[0].notes = 'remote ' + i;
        row.data = JSON.stringify(d); row.saved_at = d.savedAt;
        _pullFromSupabase = window.__realPull; _applyRemoteData(await _pullFromSupabase()); remote = true;
      }
      const what = P.randomEdit();
      if (remote) what.unshift('remote-load');
      const s = await P.save();
      results.push({ what, ok: s.ok, calls: s.calls.map(c => c.fn + ':' + c.result), bytes: s.calls.map(c => c.bytes), same: P.storedIsFull() });
    }
    const cases = record ? P.log().filter(e => e.fn === 'patch' && e.case && e.case.stored != null && (e.result === 'ok' || e.result === 'mismatch'))
      .map(e => ({ stored: e.case.stored, patch: e.case.patch, sha: e.case.sha, expected: e.case.expected || null, expect: e.result === 'ok' ? 'ok' : 'mismatch' })) : [];
    window.__cases = cases;
    return { results, nCases: cases.length, full: P.row().length };
  }, { nDr, rounds, seed, record });
}
async function dumpCases(page, label) {
  if (!CASES_OUT) return 0;
  const n = await page.evaluate(() => window.__cases.length);
  for (let i = 0; i < n; i++) {
    const line = await page.evaluate(j => JSON.stringify(window.__cases[j]), i);
    fs.appendFileSync(CASES_OUT, line + '\n');
  }
  return n;
}

test('random edit sequences on a practice of about 680 KB are saved as patches that rebuild to the exact text', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await randomRun(page, { nDr: 2000, rounds: 40, seed: 7, record: !!CASES_OUT });
  for (const x of r.results) { expect(x.ok, JSON.stringify(x.what)).toBe(true); expect(x.same, JSON.stringify(x.what)).toBe(true); }
  const patched = r.results.filter(x => x.calls.join() === 'patch:ok').length;
  expect(patched).toBeGreaterThan(30);
  expect(r.results.every(x => !x.calls.includes('patch:mismatch'))).toBe(true);
  await dumpCases(page, '680k');
});

test('random edit sequences on a 3 MB practice (18,000 DR shifts) are saved as patches that rebuild to the exact text', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await randomRun(page, { nDr: 18000, rounds: 10, seed: 11, record: !!CASES_OUT });
  expect(r.full).toBeGreaterThan(2_900_000);
  expect(r.full).toBeLessThan(3_400_000);
  for (const x of r.results) { expect(x.ok, JSON.stringify(x.what)).toBe(true); expect(x.same, JSON.stringify(x.what)).toBe(true); }
  const patched = r.results.filter(x => x.calls.join() === 'patch:ok');
  expect(patched.length).toBeGreaterThan(6);
  // A patch, not the 3 MB text (a reorder of a whole array sends that array whole).
  expect(patched.filter(x => x.bytes[0] < 60_000).length).toBeGreaterThan(5);
  expect(Math.max(...patched.map(x => x.bytes[0]))).toBeLessThan(r.full / 2);
  await dumpCases(page, '3mb');
});
