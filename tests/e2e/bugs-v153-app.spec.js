// The "low priority bugs" list, app track (rs-v153): one test per item. Each fails on rs-v152. Synthetic data only.
// From 10 on: what a check of the live rs-v153 found. Each fails on rs-v153.
const { test, expect } = require('@playwright/test');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { openApp, launchSyntheticUser } = require('./helpers');

const ROOT = path.resolve(__dirname, '..', '..', process.env.RAD_E2E_PACKAGED ? '_site' : '.');

function build() {
  const phys = (id, last, o) => Object.assign({ id, first: 'T', last, role: 'DR', drFte: 1, irFte: 0, irGroup: '', irSitePrim: null, anchorSite: null, drSubs: ['Body'], irSubs: [], address: '',
    shiftElig: { s1: true, s2: false, s3: false, home: true, wknd: true }, irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [] }, o);
  const ir = (id, last, irGroup, o) => phys(id, last, Object.assign({ role: 'IR', drFte: 0, irFte: 1, irGroup, drSubs: [] }, o));
  _isRestoring = true;
  S.irGroups = ['North', 'South']; S.drSubs = ['Body'];
  S.sites = [['CHN', 'North'], ['CHS', 'South'], ['At Home / Remote', '']].map(([name, irGroup]) => ({ name, irGroup, irAnchors: [], irFillins: [] }));
  S.physicians = [
    // nine who sort first and cannot cover a DR day shift
    ...['Aa', 'Ab', 'Ac', 'Ad', 'Ae', 'Af', 'Ag', 'Ah', 'Ai'].map((n, i) => ir(11 + i, n, i < 5 ? 'South' : 'North')),
    phys(1, 'Sick'), phys(2, 'Dray'), phys(3, 'Away'), phys(4, 'Busy'), phys(5, 'Later', { startDate: '2030-01-01' }), phys(6, 'Night', { shiftElig: { s1: false, s2: true } }), phys(7, 'Homer'),
    ir(21, 'Ill', 'North'), ir(22, 'Nash', 'North'), ir(23, 'Sato', 'South'),
  ];
  ['irShifts', 'irCalls', 'drShifts', 'weekendCalls', 'vacations', 'holidays', 'holidayDefs', 'openShifts', 'natLangRules', 'lockedMonths', 'tumorBoards', 'clinics'].forEach(k => { S[k] = []; });
  S.nextId = 5000;
  _isRestoring = false;
  _markDateIdxDirty();
  window.__wait = ms => new Promise(r => setTimeout(r, ms));
  window.__nav = pg => nav(pg, document.querySelector(`.snav-item[data-pg="${pg}"]`));
}
async function start(page, query = 'bugs153') {
  await openApp(page, `/index.html?e2e=${query}`);
  await page.evaluate(() => { window.__realLogout = window.__realLogout || doLogout; });   // the helpers replace it
  await launchSyntheticUser(page, 'superuser');
  await page.evaluate(build);
  await page.evaluate(async () => { _undoBaseline(); triggerSave(); await _pushToSupabase(); });
}
const dialog = page => page.locator('.rs-modal-overlay');

test('1 sign out: a running save is waited for, a failed one is asked about, a forced one ends anyway', async ({ page }) => {
  await start(page);
  // No connection: asked. Stay keeps the session and the edit; Sign out anyway ends it.
  await page.evaluate(() => {
    window.__rpc = _supabase.rpc;
    _supabase.rpc = async (n, a) => (/practice_cas/.test(n) ? { data: null, status: 0, error: { message: 'TypeError: Failed to fetch' } } : window.__rpc(n, a));
    S.physicians[0].address = 'edit 1'; triggerSave();
    window.__out = window.__realLogout();
  });
  await expect(dialog(page)).toContainText('changes are not saved', { timeout: 5000 });
  await dialog(page).getByRole('button', { name: 'Stay signed in' }).click();
  expect(await page.evaluate(async () => { await window.__out; return [!!CU, _hasUnsavedChanges, S.physicians[0].address]; })).toEqual([true, true, 'edit 1']);
  await page.evaluate(() => { window.__out = window.__realLogout(); });
  await dialog(page).getByRole('button', { name: 'Sign out anyway' }).click();
  expect(await page.evaluate(async () => { await window.__out; return [CU, _hasUnsavedChanges]; })).toEqual([null, false]);
  await expect(page.locator('#auth')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);

  // An edit made while a save is in the air: both reach the server, nobody is asked.
  await start(page, 'bugs153-b');
  const row = await page.evaluate(async () => {
    const real = _supabase.rpc, mock = _supabase;
    _supabase.rpc = async (n, a) => { if (/practice_cas/.test(n)) await window.__wait(400); return real(n, a); };
    S.physicians[0].address = 'first'; triggerSave();
    const p = _pushToSupabase(); await window.__wait(50);
    S.physicians[1].address = 'made during the save'; triggerSave();
    await window.__realLogout(); await p;
    const d = JSON.parse(mock.__rows.find(r => r.id === 'main').data);
    return [CU, d.physicians[0].address, d.physicians[1].address];
  });
  expect(row).toEqual([null, 'first', 'made during the save']);

  // The session ended elsewhere and the save hangs: no question, out within seconds, and told on the sign-in page.
  await start(page, 'bugs153-c');
  const forced = await page.evaluate(async () => {
    _supabase.rpc = () => new Promise(() => {});
    S.physicians[0].address = 'lost'; triggerSave();
    const t = performance.now();
    await window.__realLogout({ forced: true });
    return [CU, performance.now() - t < 7000, document.getElementById('aerr').textContent];
  });
  expect(forced).toEqual([null, true, 'You were signed out before your last changes were saved. Check the schedule after you sign in.']);
});

test('2 one Undo takes back one edit, Redo brings it back, a bulk step is one step, another device is never undone', async ({ page }) => {
  await start(page);
  const r = await page.evaluate(async () => {
    const out = {}, n = () => S.irShifts.length, add = date => {
      [['irs-phys', '22'], ['irs-date', date], ['irs-shift', '1st'], ['irs-site', 'CHN']].forEach(([id, v]) => { document.getElementById(id).value = v; });
      addIRShift();
    };
    window.confirm = () => true; window.alert = () => {};
    window.__nav('ir-shifts');
    add('2027-02-03'); await window.__wait(700); add('2027-02-04'); await window.__wait(700);
    out.one = [n()]; undoLastEdit(); out.one.push(n()); undoLastEdit(); out.one.push(n()); undoLastEdit(); out.one.push(n());   // the last press: nothing left
    redoLastEdit(); out.one.push(n()); redoLastEdit(); out.one.push(n());
    // At once, before the save went out.
    add('2027-02-05'); undoLastEdit(); out.quick = n();
    // A bulk step and an edit right after it: one press each.
    await window.__wait(700);
    const u = _holUndoBegin('bulk'); S.irShifts = []; triggerSave(); S.irCalls = [{ id: 1, physId: 22, date: '2027-02-08', callType: 'daily', irGroup: 'North' }]; triggerSave(); _holUndoEnd(u); triggerSave();
    _toastUndoStep('Bulk.', u);
    out.bulk = [[n(), S.irCalls.length]];
    [...document.querySelectorAll('#rs-toast-host button')].filter(b => b.textContent === 'Undo').pop().click();
    out.bulk.push([n(), S.irCalls.length]); redoLastEdit(); out.bulk.push([n(), S.irCalls.length]);
    await window.__wait(700);
    S.irCalls[0].notes = 'typed'; triggerSave(); undoLastEdit(); out.bulk.push(S.irCalls[0].notes || ''); undoLastEdit(); out.bulk.push([n(), S.irCalls.length]);
    // Another device saves after an edit made here: Undo does not take its work away.
    add('2027-02-09'); await _supabase.__flushFixtureEdits();
    const d = JSON.parse(_supabase.__rows.find(x => x.id === 'main').data);
    d.irShifts.push(Object.assign({}, d.irShifts[0], { id: 9999, date: '2027-02-10' }));
    _supabase.__deliverRevision(d);
    undoLastEdit(); out.remote = [S.irShifts.some(s => s.id === 9999), S.irShifts.some(s => s.date === '2027-02-09')];
    add('2027-02-11'); undoLastEdit(); out.remote.push(S.irShifts.some(s => s.id === 9999), S.irShifts.some(s => s.date === '2027-02-11'));
    // Rollback timeline: one row per step; "Revert here" closes the timeline and nothing else of the page.
    S.irShifts = S.irShifts.slice(1); triggerSave(); await window.__wait(700); S.irShifts = []; triggerSave();
    const was = JSON.stringify(_undoStack[_undoStack.length - 2].snap.irShifts);
    showUndoTimeline();
    [...document.querySelectorAll('button')].filter(b => b.textContent.includes('Revert here'))[1].click();
    out.timeline = [JSON.stringify(S.irShifts) === was, !!document.getElementById('page-dashboard'), document.getElementById('rs-confirm-title')];
    return out;
  });
  expect(r.one).toEqual([2, 1, 0, 0, 1, 2]);
  expect(r.quick).toBe(2);
  expect(r.bulk).toEqual([[0, 1], [2, 0], [0, 1], '', [2, 0]]);
  expect(r.remote).toEqual([true, true, true, false]);
  expect(r.timeline).toEqual([true, true, null]);
});

test('1b the sign-out question: a save that gets through answers it; a save conflict is told as one', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    window.__rpc = _supabase.rpc; window.__mock = _supabase;
    _supabase.rpc = async (n, a) => (/practice_cas/.test(n) ? { data: null, status: 0, error: { message: 'TypeError: Failed to fetch' } } : window.__rpc(n, a));
    S.physicians[0].address = 'late'; triggerSave();
    window.__out = window.__realLogout();
  });
  await expect(dialog(page)).toContainText('the app keeps trying to save them');
  await page.evaluate(() => { _supabase.rpc = window.__rpc; });                       // the connection is back; the app tries again by itself
  await expect(page.locator('#auth')).toBeVisible({ timeout: 12000 });
  expect(await page.evaluate(async () => { await window.__out; return [CU, JSON.parse(window.__mock.__rows.find(r => r.id === 'main').data).physicians[0].address, document.getElementById('aerr').textContent]; })).toEqual([null, 'late', '']);
  await expect(dialog(page)).toHaveCount(0);

  await start(page, 'bugs153-d');
  await page.evaluate(() => { S.physicians[0].address = 'mine'; triggerSave(); _userEditPending = true; _onSaveConflict('2099-01-01T00:00:00Z', 'test'); window.__out = window.__realLogout(); });
  await expect(dialog(page)).toContainText('Another tab or device saved the schedule first');
  await expect(dialog(page)).not.toContainText('keeps trying');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const r = _supabase.__rows.find(x => x.id === 'main'); _pullFromSupabase = async () => Object.assign(JSON.parse(r.data), { _dbSavedAt: r.saved_at });
    document.getElementById('rs-conflict-load').click();
  });                                                                                 // "Load latest version": the question closes, nobody is signed out
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(async () => { await window.__out; return [!!CU, _hasUnsavedChanges, S.physicians[0].address]; })).toEqual([true, false, '']);
});

test('2b quick clicks and key presses are one step each, typed text is one', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    let n = 0;
    const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:10px;top:5px;z-index:999999;background:#fff'; document.body.appendChild(box);
    box.innerHTML = '<button id="t-add">add</button><button id="t-busy">busy</button><input id="t-num" type="number" style="width:80px"><input id="t-text">';
    const add = () => { S.irShifts = S.irShifts.concat({ id: 6000 + (++n), physId: 22, date: '2027-03-02', shift: '1st', site: 'CHN', irGroup: 'North', notes: '' }); triggerSave(); };
    document.getElementById('t-add').onclick = add;
    document.getElementById('t-busy').onclick = () => { add(); const t = performance.now(); while (performance.now() - t < 900); };
    document.getElementById('t-num').onchange = e => { S.cfg.t153 = e.target.value; triggerSave(); };
    document.getElementById('t-text').oninput = e => { S.cfg.t153 = e.target.value; triggerSave(); };
    window.__steps = read => { const out = [read()]; for (let i = 0; i < 12 && _undoSteps().length; i++) { undoLastEdit(); out.push(read()); } _undoBaseline(); return out; };
  });
  const shifts = () => page.evaluate(() => window.__steps(() => S.irShifts.length)), typed = () => page.evaluate(() => window.__steps(() => S.cfg.t153 || ''));
  for (let i = 0; i < 6; i++) await page.locator('#t-add').click();
  expect(await shifts()).toEqual([6, 5, 4, 3, 2, 1, 0]);
  // The page is busy with the first click when the second one comes.
  const at = async id => { const b = await page.locator(id).boundingBox(); return { x: b.x + 5, y: b.y + 5, button: 'left', clickCount: 1 }; };
  const a = await at('#t-busy'), b = await at('#t-add'), c = await page.context().newCDPSession(page);
  const click = p => Promise.all(['mousePressed', 'mouseReleased'].map(type => c.send('Input.dispatchMouseEvent', { type, ...p })));
  await Promise.all([click(a), page.waitForTimeout(300).then(() => click(b))]);
  expect(await shifts()).toEqual([2, 1, 0]);
  // Arrow keys in a number field: one step each. A field left for a button: the field, then the button.
  await page.locator('#t-num').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  expect(await typed()).toEqual(['3', '2', '1', '']);
  await page.locator('#t-num').fill('7'); await page.locator('#t-add').click();
  expect(await page.evaluate(() => window.__steps(() => (S.cfg.t153 || '') + '/' + S.irShifts.length))).toEqual(['7/1', '7/0', '/0']);
  await page.locator('#t-text').pressSequentially('a name', { delay: 60 });
  expect(await typed()).toEqual(['a name', '']);
});

test("2c a colleague's time log or swap request leaves my Undo as it is; a step that changed nothing is not in the timeline", async ({ page }) => {
  await start(page);
  const r = await page.evaluate(async () => {
    const out = {}, row = () => JSON.parse(_supabase.__rows.find(x => x.id === 'main').data);
    // Postgres: jsonb as text (keys by length, then bytes), as the server's own functions write the row back.
    const pg = v => Array.isArray(v) ? v.map(pg) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map(k => [k, pg(v[k])])) : v;
    const add = id => { S.irShifts = S.irShifts.concat({ id, physId: 22, date: '2027-03-02', shift: '1st', site: 'CHN', irGroup: 'North', notes: 'n' }); S.nextId = id + 1; triggerSave(); };
    _supabase.__deliverRevision(pg(row()));
    add(5000); await _supabase.__flushFixtureEdits(); await window.__wait(600);
    S.lockedMonths = ['2027-01']; await _supabase.__flushFixtureEdits(); await window.__wait(600);       // changes nothing Undo covers
    const d = pg(row()); d.timeLogEntries = [{ id: 5001, physId: 2, date: '2027-03-01', minutes: 10 }]; d.nextId = 5002;
    _supabase.__deliverRevision(d);
    out.order = [Object.keys(S.irShifts[0])[1], _undoSteps().length];
    undoLastEdit(); out.lock = S.irShifts.length;                                                        // the newest change is the lock: told first (see 11)
    undoLastEdit(); out.undo = [S.irShifts.length, S.timeLogEntries.length, S.nextId]; redoLastEdit(); out.redo = [S.irShifts.length, S.nextId];
    // A real change in the same update still ends the history.
    const e = pg(row()); e.irShifts = [Object.assign({}, S.irShifts[0], { notes: 'm' })]; await _supabase.__flushFixtureEdits(); _supabase.__deliverRevision(e);
    undoLastEdit(); out.real = [S.irShifts[0].notes, _undoSteps().length];
    // Timeline: two shifts, then a month locked.
    await window.__wait(600); add(5010); await window.__wait(600); add(5011); await window.__wait(600); S.lockedMonths = ['2027-02']; triggerSave(); await window.__wait(600);
    showUndoTimeline();
    const b = [...document.querySelectorAll('button')].filter(b => b.textContent.includes('Revert here'));
    out.rows = b.length; b[0].click(); out.back = S.irShifts.map(s => s.id);
    return out;
  });
  expect(r).toEqual({ order: ['date', 1], lock: 1, undo: [0, 1, 5002], redo: [1, 5002], real: ['m', 0], rows: 2, back: [5000, 5010] });
});

test('3 Undo after a practice switch brings nothing back from the other practice', async ({ page }) => {
  await start(page);
  const r = await page.evaluate(async () => {
    window.confirm = () => true;
    S.irShifts.push({ id: 900, physId: 22, date: '2027-02-03', shift: '1st', site: 'CHN', irGroup: 'North', notes: '' });
    await _supabase.__flushFixtureEdits();
    deleteIRShift(900);
    _resetPracticeSession();                       // what switchPractice and sign-out do; then the other practice's data
    _isRestoring = true; S.irShifts = []; _isRestoring = false;
    undoLastEdit();
    const ring = S.irShifts.length;
    [...document.querySelectorAll('#rs-toast-host button')].find(b => b.textContent === 'Undo').click();
    return { ring, toast: S.irShifts.length };
  });
  expect(r).toEqual({ ring: 0, toast: 0 });
});

test('4 a NUL or half an emoji in a text does not stop the saves, and normal text is sent byte for byte', async ({ page }) => {
  await start(page);
  const r = await page.evaluate(async () => {
    // As Postgres does: jsonb has no \u0000 and no lone surrogate.
    const real = _supabase.rpc, bad = /(?:^|[^\\])(?:\\\\)*\\u(?:0000|d[89a-f])/;
    const refuse = t => (bad.test(t) ? { data: null, status: 400, error: { code: '22P05', message: 'unsupported Unicode escape sequence' } } : null);
    _supabase.rpc = async (n, a) => (n === 'rs_save_practice_cas' ? refuse(a.p_data) : n === 'rs_patch_practice_cas' ? refuse(JSON.stringify(a.p_patch)) : null) || real(n, a);
    const row = () => JSON.parse(_supabase.__rows.find(x => x.id === 'main').data), log = () => _supabase.__saveLog.slice(-1).map(c => c.fn + ':' + c.result)[0];
    const out = {}, P = S.physicians, emoji = '\u{1F912}';
    const save = async () => { triggerSave(); const ok = await _pushToSupabase(); clearTimeout(_saveTimeout); return ok; };
    P[0].address = 'a' + emoji + '\\u0000 \\\\ud83d \t\u0001 "é"'; out.normal = await save(); out.kept = row().physicians[0].address === P[0].address;
    P[1].address = 'nul\0here'; P[2].address = 'cut ' + emoji.slice(0, 1); S.cfg.note153 = emoji.slice(1) + 'x';
    out.saved = [await save(), log(), row().physicians[1].address, row().physicians[2].address, row().cfg.note153];
    P[3].address = 'next'; out.next = [await save(), log(), row().physicians[3].address];
    P[1].address = P[2].address = ''; delete S.cfg.note153;
    const text = JSON.stringify(_buildPersistedPayload('online'));
    out.same = _rsSerializePayload(JSON.parse(text)).text === text;
    return out;
  });
  expect(r).toEqual({ normal: true, kept: true, saved: [true, 'patch:ok', 'nulhere', 'cut ', 'x'], next: [true, 'patch:ok', 'next'], same: true });
});

test('5 Sick day: the dialog works and offers the physicians who can cover', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const today = fmtDate(new Date()), row = (id, physId, shift, o) => Object.assign({ id, physId, date: today, shift, site: 'CHN', sub: 'Body', notes: '' }, o);
    S.drShifts = [row(101, 1, '1st'), row(102, 4, '1st'), row(103, 7, 'Home')];
    S.vacations = [{ id: 201, physId: 3, start: today, end: today, type: 'Vacation' }];
    S.irShifts = [{ id: 301, physId: 21, date: today, shift: '1st', site: 'CHN', irGroup: 'North', notes: '' }];
    S.irCalls = [{ id: 401, physId: 21, date: today, callType: 'daily', irGroup: 'North', site: '', notes: '' }];
    _markDateIdxDirty();
    openSickDayCoverage();
  });
  const cover = async (last, rowText) => {
    await dialog(page).locator('#sick-phys').selectOption({ label: `${last}, T` });
    await dialog(page).getByRole('button', { name: 'Find affected shifts' }).click();
    const row = dialog(page).locator('tr', { hasText: rowText });
    await row.getByRole('button', { name: 'Suggest cover' }).click();
    return row;
  };
  let row = await cover('Sick', '1st CHN');
  await expect(row.locator('option')).toHaveText(['Dray, T', 'Homer, T (home shift that day)']);
  await row.getByRole('button', { name: 'Apply' }).click();
  expect(await page.evaluate(() => S.drShifts[0].physId)).toBe(2);
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  // IR: the group's own physicians; the one who takes the call can take the day too.
  await page.evaluate(() => openSickDayCoverage());
  row = await cover('Ill', 'IR Call');
  await expect(row.locator('option')).toHaveText(['Af, T', 'Ag, T', 'Ah, T', 'Ai, T', 'Nash, T']);
  await row.locator('select').selectOption({ label: 'Nash, T' });
  await row.getByRole('button', { name: 'Apply' }).click();
  row = dialog(page).locator('tr', { hasText: 'IR 1st CHN' });
  await row.getByRole('button', { name: 'Suggest cover' }).click();
  await expect(row.locator('option')).toHaveText(['Af, T', 'Ag, T', 'Ah, T', 'Ai, T', 'Nash, T']);
});

test('6 dark mode: dialogs and cards are dark with light text; light mode and paper stay as they were', async ({ page }) => {
  await start(page);
  const look = () => page.evaluate(async () => {
    const lum = c => { const m = c.match(/[\d.]+/g).map(Number); return m.length > 3 && m[3] === 0 ? null : (m[0] * 0.3 + m[1] * 0.59 + m[2] * 0.11) / 255; };
    const bg = el => { for (; el; el = el.parentElement) { const l = lum(getComputedStyle(el).backgroundColor); if (l !== null && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)') return l; } return 1; };
    const diff = el => Math.round(Math.abs(lum(getComputedStyle(el).color) - bg(el)) * 100) / 100, out = {};
    _modalConfirm({ title: 'T', body: 'B' });
    let d = document.querySelector('.rs-modal-overlay');
    out.modal = [...d.querySelectorAll('div > div > div, button')].filter(e => /^(T|B|Cancel|Confirm)$/.test(e.textContent)).map(diff); out.modalBg = bg(d.firstChild);
    _modalClose();
    _rsConfirm({ title: 'T', body: 'B' });
    d = [...document.querySelectorAll('[role=dialog]')].pop();
    out.rs = [...d.querySelectorAll('#rs-confirm-title, button')].map(diff); d.querySelector('[data-rs-action=cancel]').click();
    window.__nav('physicians');
    out.card = diff(document.querySelector('#page-physicians .card-title, #page-physicians .card'));
    out.vars = ['--bg', '--bg2', '--txt', '--bdr', '--blue', '--sh'].map(k => getComputedStyle(document.body).getPropertyValue(k).trim());
    return out;
  });
  const light = await look();
  await page.evaluate(() => document.body.setAttribute('data-theme', 'dark'));
  const dark = await look();
  expect(Math.min(...dark.modal, ...dark.rs, dark.card)).toBeGreaterThan(0.4);
  expect(dark.modal.length).toBeGreaterThan(3);
  expect(dark.modalBg).toBeLessThan(0.2);
  // Boxes that had a fixed white ground: the first column of Subspecialty coverage, the widget kit's boxes and pairing code.
  expect(await page.evaluate(() => {
    S.drShifts = [{ id: 1, physId: 2, date: fmtDate(new Date()), shift: '1st', site: 'CHN', sub: 'Body', notes: '' }]; _markDateIdxDirty();
    renderSubspecialtyCoverage();
    return [getComputedStyle(document.querySelector('#subcov-result tbody td')).backgroundColor, /background:white/.test(generateWidgetInstallKit + generateWidgetPairing)];
  })).toEqual(['rgb(28, 28, 30)', false]);
  expect(light.vars).toEqual(['#f5f4f0', '#fff', '#18181b', '#e4e4e7', '#2563eb', '0 1px 3px rgba(0,0,0,.07),0 1px 2px rgba(0,0,0,.04)']);
  await page.emulateMedia({ media: 'print' });
  expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--bg2').trim())).toBe('#fff');
});

test('7 My Schedule on a phone: every date stands under its weekday', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  const off = await page.evaluate(() => {
    CU.physId = 2; localStorage.setItem('rs.mysched.view', 'month');
    document.body.setAttribute('data-cal-mode', 'grid');   // a phone starts in list mode; the grid is the 📅 button
    window.__nav('my-schedule'); document.getElementById('my-mo').value = '2027-05'; renderMySched();   // May 1, 2027 is a Saturday
    const left = e => Math.round(e.getBoundingClientRect().left);
    const heads = [...document.querySelectorAll('#mysched-grid-section .cal-hd')].map(left);
    const days = [...document.querySelectorAll('#mysched-grid-section .cal-day:not(.other)')];
    return { heads: new Set(heads).size, days: days.length, wrong: days.filter((e, i) => Math.abs(left(e) - heads[new Date(2027, 4, i + 1).getDay()]) > 2).length };
  });
  expect(off).toEqual({ heads: 7, days: 31, wrong: 0 });
});

test('8 a half weekend shows only the day held, on My Schedule and in the All Call workbook', async ({ page }) => {
  await start(page);
  const r = await page.evaluate(() => {
    const out = {};
    CU.physId = 2;
    S.weekendCalls = [
      { id: 1, physId: 2, satDate: '2027-03-06', sunDate: '2027-03-07', wshift: 'day', sub: 'Body', site: 'CHN', covDay: '2027-03-07', covFrom: '07:00', covTo: '12:00' },
      { id: 2, physId: 2, satDate: '2027-03-20', sunDate: '2027-03-21', wshift: 'day', sub: 'Body', site: 'CHN' },
      { id: 3, physId: 2, satDate: '2027-07-31', sunDate: '2027-08-01', wshift: 'day', sub: 'Body', site: 'CHN', covDay: '2027-08-01' },
    ];
    const month = ym => {
      document.getElementById('my-mo').value = ym; renderMySched();
      return [...document.querySelectorAll('#mysched-grid-section .cal-day')].filter(c => c.textContent.includes('Wknd Call')).map(c => c.querySelector('.cal-num').textContent);
    };
    window.__nav('my-schedule');
    out.month = month('2027-03'); out.july = month('2027-07'); out.august = month('2027-08');
    month('2027-03'); document.body.setAttribute('data-cal-mode', 'list'); _renderCalendarListView();               // what a phone shows
    out.phone = [...document.querySelector('#mysched-grid-section .rs-cal-list').children].filter(c => c.textContent.includes('Weekend Call')).map(c => c.querySelector('.rs-cal-day-num').firstChild.textContent);
    out.day = ['2027-03-06', '2027-03-07', '2027-03-20', '2027-03-21'].map(d => _mySchedDayEvents(2, d).weekendCalls.length);
    localStorage.setItem('rs.mysched.focusDate', '2027-03-06'); renderMySched();
    const list = () => [...document.querySelectorAll('#mysched-list-section tbody tr')].map(t => t.textContent);
    out.listSat = list().length;                  // the week that ends on the Saturday they do not work
    localStorage.setItem('rs.mysched.focusDate', '2027-03-07'); renderMySched(); out.listSun = list().map(t => t.slice(0, 34));
    window.prompt = () => '2027'; let sheets; _xlsxDownload = (n, s) => { sheets = s; };
    exportAllCallWorkbook('2027');
    out.book = sheets[0].rows.slice(1).map(x => x.slice(0, 5).join(' '));
    return out;
  });
  expect(r).toEqual({
    month: ['7', '20', '21'], july: [], august: ['1'], phone: ['7', '20', '21'], day: [0, 1, 1, 1],
    listSat: 0, listSun: ['2027-03-07Weekend Call 07:00–12:00'],
    book: ['2027-03-07 2027-03-07 Sun DR weekend call Day 07:00–12:00', '2027-03-20 2027-03-21 Sat–Sun DR weekend call Day', '2027-08-01 2027-08-01 Sun DR weekend call Day'],
  });
});

test('9 offline, a link with a query string opens the app', async ({ browser }) => {
  // As the real host: /index.html is redirected to /, unknown paths get the app.
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/index.html') { res.writeHead(308, { Location: '/' + u.search }); return res.end(); }
    const file = /^\/(vendor|icons)\/[\w.-]+$|^\/sw\.js$|^\/manifest\.webmanifest$/.test(u.pathname) ? u.pathname.slice(1) : 'index.html';
    res.writeHead(200, { 'Content-Type': /\.js$/.test(file) ? 'application/javascript' : /\.html$/.test(file) ? 'text/html; charset=utf-8' : 'application/octet-stream', 'Cache-Control': 'public, max-age=0, must-revalidate' });
    res.end(fs.readFileSync(path.join(ROOT, file)));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://localhost:${server.address().port}/`, ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await expect.poll(() => page.evaluate(async () => !!(navigator.serviceWorker.controller && await caches.match('/'))), { timeout: 20000 }).toBe(true);
    await ctx.setOffline(true);
    await page.goto(url + '?v=1');
    expect(await page.evaluate(() => [typeof launchApp, location.search])).toEqual(['function', '?v=1']);
  } finally {
    await ctx.close();
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
});

/* ── Found on the live rs-v153 ── */

test("10 Redo after a colleague's time log gives out no shift id twice", async ({ page }) => {
  await start(page);
  const r = await page.evaluate(async () => {
    const row = () => JSON.parse(_supabase.__rows.find(x => x.id === 'main').data);
    const add = date => { S.irShifts = S.irShifts.concat({ id: S.nextId++, physId: 22, date, shift: '1st', site: 'CHN', irGroup: 'North', notes: '' }); _undoSettle(); };
    _supabase.__deliverRevision(row());
    ['2027-02-01', '2027-02-02', '2027-02-03'].forEach(add);
    for (let i = 0; i < 3; i++) undoLastEdit();
    await _supabase.__flushFixtureEdits();
    const d = row(); d.timeLogEntries = [{ id: d.nextId++, physId: 2, date: '2027-02-01', minutes: 10 }]; _supabase.__deliverRevision(d);
    const out = [S.irShifts.length, S.nextId];
    for (let i = 0; i < 3; i++) redoLastEdit();
    add('2027-02-04');
    return out.concat(S.irShifts.map(s => s.id), S.nextId);
  });
  expect(r).toEqual([0, 5001, 5000, 5001, 5002, 5003, 5004]);   // rs-v153: 5000, 5001, 5002, 5001
});

test('11 Undo after a change it does not cover (a day note, a locked month) says so first, and goes further back on the next press', async ({ page }) => {
  await start(page);
  const r = await page.evaluate(() => {
    const out = {}, n = () => S.irShifts.length, told = [];
    _toast = msg => { told.push(msg); };
    const say = () => told.splice(0).map(t => (/cannot be undone here\. Press/.test(t) ? 'again' : /cannot be undone here\.$/.test(t) ? 'no' : t)).join();
    const step = f => { f(); triggerSave(); _undoSettle(); };
    const add = () => step(() => { S.irShifts = S.irShifts.concat({ id: S.nextId++, physId: 22, date: '2027-03-02', shift: '1st', site: 'CHN', irGroup: 'North', notes: '' }); });
    const note = t => step(() => { S.cellNotes = { '2027-03-01': t }; }), lock = m => step(() => { S.lockedMonths = [m]; });
    const undo = () => { undoLastEdit(); return [n(), say()].join(' '); };
    // the note stays, and the first press leaves the older shift alone
    add(); note('conference at noon'); out.note = [undo(), undo(), undo()]; out.kept = S.cellNotes['2027-03-01'];
    // a month locked between two edits: told when Undo comes to it, also after a Redo
    add(); lock('2027-03'); add(); out.between = [undo(), undo(), undo()];
    redoLastEdit(); redoLastEdit(); out.redo = n();
    undoLastEdit(); redoLastEdit(); say(); lock('2027-04'); out.after = [undo(), undo()];
    // nothing changed, or only an empty list was made: no press is lost
    _undoBaseline(); while (_undoSteps().length) undoLastEdit(); say();
    add(); step(() => {}); step(() => { S.publishLog = []; }); out.nothing = undo();
    // only such a change
    note('x'); out.only = [undo(), undo()];
    // the button of a bulk message names its step
    const u = _holUndoBegin('bulk'); S.irShifts = []; S.irCalls = [{ id: 1, physId: 22, date: '2027-02-08', callType: 'daily', irGroup: 'North' }]; _holUndoEnd(u); _undoSettle();
    _toastUndoStep('Bulk.', u); lock('2027-05');
    [...document.querySelectorAll('#rs-toast-host button')].filter(b => b.textContent === 'Undo').pop().click(); out.bulk = [S.irCalls.length, say()];
    return out;
  });
  expect(r).toEqual({
    note: ['1 again', '0 ', '0 '], kept: 'conference at noon',
    between: ['1 ', '1 again', '0 '], redo: 2, after: ['2 again', '1 '],
    nothing: '0 ', only: ['0 no', '0 '], bulk: [0, ''],
  });
});

test('12 sick day: a shift read from home can be covered by a physician whose allowed sites are hospitals', async ({ page }) => {
  await start(page);
  expect(await page.evaluate(() => {
    const date = '2027-03-02', who = a => _sickCoverCands(1, { kind: 'dr', date, ...a }).map(c => c.p.last);
    S.physicians.filter(p => p.role === 'DR').forEach(p => { p.allowedSites = ['CHN']; });
    return [['2nd', 'At Home / Remote'], ['Home', 'At Home / Remote'], ['1st', 'CHN'], ['1st', 'CHS']].map(([shift, site]) => who({ shift, site }).join());
  })).toEqual(['Night', 'Away,Busy,Dray,Homer,Night', 'Away,Busy,Dray,Homer', '']);
});

// The app with its own auth client and a pretend server; nothing leaves this machine. net.off: no connection;
// net.slow(url): ms before an answer, Infinity for none. signIn puts a session in the browser and opens the app with it.
async function realClient(page) {
  const net = { off: false, slow: () => 0, log: [], row: null, n: 0 }, now = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const user = { id: 'u1', aud: 'authenticated', email: 'e2e@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'E2E', last: 'User' } };
  const session = (refresh, exp = now + 3600) => ({ access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp, aal: 'aal2', amr: [], session_id: 's1', role: 'authenticated' })}.sig`, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user });
  await page.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await page.routeWebSocket(/.*/, () => {});                                      // opens, and never answers
  await page.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()); net.log.push(u.pathname);
    if (net.off || !/supabase\.co$/.test(u.hostname)) return r.abort('internetdisconnected');
    const ms = net.slow(u.pathname); if (ms === Infinity) return; if (ms) await new Promise(x => setTimeout(x, ms));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
    if (/\/logout/.test(u.pathname)) return r.fulfill({ status: 204, headers: cors }).catch(() => {});
    if (/\/token/.test(u.pathname)) return json(session('refreshed-' + ++net.n));
    if (/\/rpc\/rs_save_practice_cas/.test(u.pathname)) return json({ ok: false, conflict: true, current_saved_at: net.row.saved_at });
    if (/\/rest\/v1\/radscheduler$/.test(u.pathname) && q.method() === 'GET') return /vnd.pgrst.object/.test(q.headers().accept || '') ? json(net.row) : json([net.row]);
    return json(q.method() === 'GET' ? [] : {});
  });
  await page.goto('/index.html?e2e=real', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  await page.waitForTimeout(400);                                                 // the sign-in page: the app now listens for sign-ins and sign-outs
  await page.evaluate(build);
  const at = '2026-12-01T10:00:00.000Z';
  net.row = await page.evaluate(at => ({ id: 'main', data: JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users: [], savedAt: at, _schemaVersion: _SCHEMA_VERSION })), saved_at: at }), at);
  net.store = (refresh, exp) => page.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), session(refresh, exp));
  net.signIn = async refresh => {
    await net.store(refresh);
    await page.evaluate(async u => {
      _prBootWatcher = _initPresence = _startAutoRefreshTrafficLoop = _bootOnCallReminders = _runDailyBackupIfDue = () => {};
      _hydrateUserFromSession(u); await launchApp();
    }, user);
  };
  net.now = () => page.evaluate(() => ({ auth: document.getElementById('auth').style.display !== 'none', app: document.getElementById('app').style.display !== 'none', cover: document.getElementById('session-restore-overlay').style.display !== 'none',
    user: !!CU, stored: JSON.parse(localStorage.getItem('radscheduler-auth') || '{}').refresh_token || '' }));
  net.expired = now - 60;
  return net;
}
const OUT = { auth: true, app: false, cover: false, user: false, stored: '' }, IN = { auth: false, app: true, cover: false, user: true };

test('13 signing out offline with an expired sign-in: the schedule is off the screen at once, the session is gone, the next sign-in stays', async ({ page }) => {
  test.setTimeout(90000);
  const net = await realClient(page);
  await net.signIn('first');
  expect(await net.now()).toEqual({ ...IN, stored: 'first' });
  net.off = true; await net.store('first', net.expired);                           // the laptop slept, and has no network
  await page.getByRole('button', { name: 'Sign Out' }).click();
  expect(await net.now()).toMatchObject({ auth: false, app: false, cover: true });
  await expect(page.getByText('Signing out…')).toBeVisible();
  await expect.poll(net.now, { timeout: 12000 }).toEqual(OUT);                       // rs-v153: 26 s, and the session stayed in the browser
  // The network is back while the client still tries: what it gets for the old session does not touch the next sign-in.
  const tries = net.log.filter(p => /\/token/.test(p)).length;
  net.off = false; await net.signIn('second');
  await expect.poll(() => net.log.filter(p => /\/token/.test(p)).length, { timeout: 20000 }).toBeGreaterThan(tries);
  await page.waitForTimeout(700);
  expect(await net.now()).toEqual({ ...IN, stored: 'second' });
  // A server that does not answer the sign-out.
  net.slow = p => (/\/logout/.test(p) ? Infinity : 0);
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(net.now, { timeout: 12000 }).toEqual(OUT);
  await net.signIn('third'); await page.waitForTimeout(2500);
  expect(await net.now()).toEqual({ ...IN, stored: 'third' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(net.now).toEqual({ ...IN, stored: 'third' });                     // a signed-in browser still opens the app
});

test('14 an edit made while the server is told of the sign-out leaves nothing behind for the next sign-in', async ({ page }) => {
  const net = await realClient(page); net.slow = p => (/\/logout/.test(p) ? 2500 : 0);
  await net.signIn('first');
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForTimeout(300); await page.keyboard.press('Shift');
  await page.evaluate(() => { S.physicians[0].address = 'too late'; triggerSave(); });
  await expect.poll(net.now).toEqual(OUT);
  const look = () => page.evaluate(() => [_hasUnsavedChanges, _userEditPending, !!_saveConflict, !!document.getElementById('rs-conflict-banner')]);
  expect(await look()).toEqual([false, false, false, false]);
  const d = JSON.parse(net.row.data); d.physicians[1].address = 'saved by a colleague'; d.savedAt = '2026-12-02T10:00:00.000Z'; net.row = { id: 'main', data: JSON.stringify(d), saved_at: d.savedAt };
  await net.signIn('second');
  expect(await page.evaluate(() => S.physicians.slice(0, 2).map(p => p.address))).toEqual(['', 'saved by a colleague']);
  expect(await look()).toEqual([false, false, false, false]);
});

test('15 a forced sign-out leaves nothing of the practice open over the sign-in page', async ({ page }) => {
  await start(page);
  const r = await page.evaluate(async () => {
    CU.physId = 2; const day = addDays(fmtDate(new Date()), 3);
    S.drShifts = [{ id: 1, physId: 2, date: day, shift: '1st', site: 'CHN', sub: 'Body', notes: '' }]; S.openShifts = [{ id: 9, date: day, shiftType: 'Weekend Call', sub: 'Body', site: 'CHN', group: 'DR', claimedBy: null }]; _markDateIdxDirty();
    window.alert = () => {}; window.prompt = t => (/last name/.test(t) ? 'Dray' : day);
    const over = () => [...document.body.children].filter(e => !/^(SCRIPT|STYLE)$/.test(e.tagName) && !/^(app|auth|rs-toast-host|rs-save-dot|rs-conn-dot)$/.test(e.id) && /Dray|Practice data|patient|Weekend Call|swap partner/i.test(e.textContent + e.innerHTML) && [e, ...e.querySelectorAll('*')].some(x => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden'));
    let answer = null; _rsConfirm({ title: 'Ask', body: 'Practice data' }).then(a => { answer = a; });
    codingLoadFromPacs(); openSwapSuggestModal(); _osOpenClaimDialog(9, 2); showAssignmentRationale('dr', 1); explainPhysicianState(); openCommandPalette(); _showQuickAssign(day, document.body);
    _showContextMenu(5, 5, [{ label: 'Dray' }]); document.getElementById('dtd-modal').style.display = 'flex';
    const before = over().map(e => e.id || e.textContent.trim().slice(0, 3));
    await window.__realLogout({ forced: true, noSave: true });
    return { before, answer, after: over().map(e => e.id || e.outerHTML.slice(0, 80)), dtd: document.getElementById('dtd-modal').style.display, auth: document.getElementById('auth').style.display };
  });
  expect(r.before).toHaveLength(9);
  expect(r).toMatchObject({ answer: false, after: [], dtd: 'none', auth: 'flex' });
});
