// A lighter start (after rs-v153). The CPT coding and PACS scripts are inert <script type="text/plain"> blocks that
// run on first use; the PACS / peer-review poll rests while there is nothing to poll for; the drive-time refresh
// runs only for an administrator with a Maps key. Plus two leftovers of rs-v153: My Schedule in list mode on a
// phone, and the half weekend in the digest, the .ics, the dashboard and the booking check. Synthetic data only.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { openApp, installSyntheticSupabase } = require('./helpers');

const CSP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'vercel.json'), 'utf8')).headers
  .flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value;
const REPORT = 'CT HEAD WITHOUT CONTRAST\nTECHNIQUE: Noncontrast axial CT of the head.\nFINDINGS: No hemorrhage.\nIMPRESSION: Normal.';

// Sign in as a synthetic user against the helpers.js mock. rs_reports / rs_peer_reviews come from window.__rows and
// are counted in window.__calls; `broken` makes reading them fail. The realtime channel keeps its handlers and
// answers a subscribe with `rtStatus` when one is given.
async function start(page, { role = 'admin', clock = false, csp = false, rtStatus = null, reports = 0, myPending = 0, broken = false, hash = '' } = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.__dialogs = [];
  page.on('dialog', d => { page.__dialogs.push(d.message()); (page.__accept ? d.accept() : d.dismiss()).catch(() => {}); });
  await page.route('**://maps.googleapis.com/**', r => r.abort());
  if (clock) await page.clock.install();
  if (csp) {
    await page.route(/\/index\.html(\?.*)?$/, async route => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': CSP } });
    });
  }
  await openApp(page, '/index.html?e2e=light' + hash);
  await page.evaluate(() => { window.__real = { logout: doLogout, traffic: _startAutoRefreshTrafficLoop }; });   // the helpers replace them
  await installSyntheticSupabase(page);
  await page.evaluate(async o => {
    const mock = window.__rsMockSupabase;
    window.__calls = {}; window.__broken = o.broken;
    window.__rows = { rs_reports: [], rs_peer_reviews: [] };
    const query = rows => {
      let r = rows.slice();
      const answer = () => Promise.resolve(window.__broken ? { data: null, error: { message: 'synthetic outage' } } : { data: r, error: null });
      const p = new Proxy({}, { get(_, k) {
        if (k === 'then') return (res, rej) => answer().then(res, rej);
        if (k === 'eq') return (c, v) => { r = r.filter(x => String(x[c]) === String(v)); return p; };
        if (k === 'limit') return n => { r = r.slice(0, n); return p; };
        if (k === 'maybeSingle') return () => Promise.resolve({ data: r[0] || null, error: null });
        return () => p;
      } });
      return p;
    };
    const from = mock.from.bind(mock), rpc = mock.rpc.bind(mock);
    mock.from = t => { window.__calls[t] = (window.__calls[t] || 0) + 1; return (t in window.__rows) ? query(window.__rows[t]) : from(t); };
    window.__scored = [];
    mock.rpc = async (n, a) => {
      if (n === 'rs_coding_page') return { data: window.__rows.rs_reports.filter(r => r.wrvu == null).map(r => ({ ...r })), error: null };
      if (n === 'rs_store_report_score') { window.__rows.rs_reports.find(r => r.report_uid === a.p_uid).wrvu = a.p_wrvu; window.__scored.push([a.p_uid, (a.p_codes || []).map(c => c.code).join()]); return { data: true, error: null }; }
      return rpc(n, a);
    };
    window.__channels = [];
    mock.channel = name => {
      const ch = { name, handlers: [], cbs: [], gone: false,
        on(ev, f, cb) { ch.handlers.push({ table: f && f.table, cb }); return ch; },
        subscribe(cb) { if (typeof cb === 'function') { ch.cbs.push(cb); if (o.rtStatus) setTimeout(() => cb(o.rtStatus), 0); } return ch; },
        unsubscribe() { ch.gone = true; return Promise.resolve('ok'); } };
      window.__channels.push(ch);
      return ch;
    };
    const live = () => window.__channels.filter(c => /^rs-reports-/.test(c.name) && !c.gone);
    window.__rtStatus = st => live().forEach(c => c.cbs.forEach(cb => cb(st)));                                    // a join, a rejoin, a drop
    window.__rtFire = t => live().forEach(c => c.handlers.forEach(h => { if (h.table === t) h.cb({ table: t }); })); // the server wrote a row
    window.__addReport = (uid, o) => window.__rows.rs_reports.push({ report_uid: uid, practice_id: 'main', phys_id: 2, accession: uid, exam: 'CT head', signed_at: '2026-03-02T10:00:00Z', service_date: '2026-03-02', wrvu: null, ...o });
    window.__addReview = id => window.__rows.rs_peer_reviews.push({ id, practice_id: 'main', report_uid: 'x', accession: id, reviewed_phys_id: 3, reviewer_phys_id: 2, reviewer_uid: 'e2e-user', score: null, status: 'pending', quarter: '2026-Q1', ts: '2026-03-02T10:00:00Z', origin: 'auto' });
    window.__nav = pg => nav(pg, document.querySelector(`.snav-item[data-pg="${pg}"]`));
    window.__signIn = async (role, id = 'main') => {
      CU = { id: 'e2e-user', email: 'e2e@example.com', role, first: 'E2E', last: 'User', practiceId: 'main', physId: 2 };
      _ROW_ID = id; _PRACTICE_ID = id; _PRACTICES = [{ id: 'main', name: 'E2E Practice' }, { id: 'second', name: 'Second Practice' }];
      launchApp._running = false;
      await launchApp();
      document.getElementById('auth').style.display = 'none';
      document.getElementById('app').style.display = 'flex';
      const adm = role === 'admin' || role === 'superuser';
      document.querySelectorAll('.admin-only').forEach(el => { el.style.display = adm ? (el.classList.contains('page') ? '' : 'block') : 'none'; });
    };
    for (let i = 0; i < o.reports; i++) window.__addReport('rep-' + i, { wrvu: 1 });
    for (let i = 0; i < o.myPending; i++) window.__addReview('pr-' + i);
    _isRestoring = true;
    S.irGroups = ['North']; S.drSubs = ['Body'];
    S.sites = [{ name: 'Alpha', irGroup: 'North', irAnchors: [], irFillins: [] }, { name: 'At Home / Remote', irGroup: '' }];
    S.physicians = [2, 3, 4].map(id => ({ id, first: 'T', last: 'Doc' + id, role: 'DR', drFte: 1, irFte: 0, irGroup: '', drSubs: ['Body'], irSubs: [], address: '', shiftElig: { s1: true, s2: true, home: true, wknd: true },
      irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [] }));
    ['irShifts', 'irCalls', 'drShifts', 'weekendCalls', 'vacations', 'holidays', 'holidayDefs', 'openShifts', 'natLangRules', 'tumorBoards', 'clinics'].forEach(k => { S[k] = []; });
    _isRestoring = false; _markDateIdxDirty();
    await window.__signIn(o.role);
  }, { role, rtStatus, reports, myPending, broken });
  return errors;
}
const navTo = (page, pg) => page.evaluate(pg => window.__nav(pg), pg);
const state = page => page.evaluate(() => ({ ..._rsFeatState }));
const settled = page => page.waitForFunction(() => _rsRowsKnown !== null);             // the sign-in check has its answer
const poll = page => page.evaluate(() => (!_rsPollTimer ? 'none' : _rsQuiet ? 'quiet' : '45 s'));
const calls = page => page.evaluate(() => [window.__calls.rs_reports || 0, window.__calls.rs_peer_reviews || 0]);   // [reports, reviews]
const badge = page => page.locator('.snav-item[data-pg="peer-review"] .pr-nav-badge');
const note = (page, pg) => page.locator(`#page-${pg} > .rs-feat-fail`);

/* ── Page scripts on first use ── */

test('start: the coding and PACS scripts do not run, and old PACS drafts are still removed', async ({ page }) => {
  await page.addInitScript(() => { if (location.protocol !== 'about:') localStorage.setItem('rs.pacs.connections', '[{"password":"old draft"}]'); });
  const errors = await start(page);
  await settled(page);
  expect(await page.evaluate(() => ({
    blocks: [...document.querySelectorAll('script[id^="rs-feat-"]')].map(s => s.id + ' ' + s.type),
    ran: [typeof window.codingScore, typeof window.RVU_REFERENCE, typeof window.pacsOpenConnections, !!window.__pacsLoaded, !!window.__codingEngineLoaded],
    table: document.querySelectorAll('#rvuref-results *').length, draft: localStorage.getItem('rs.pacs.connections'),
  }))).toEqual({
    blocks: ['rs-feat-coding-rvu text/plain', 'rs-feat-coding-engine text/plain', 'rs-feat-pacs text/plain'],
    ran: ['undefined', 'undefined', 'undefined', false, false], table: 0, draft: null,
  });
  expect((await page.evaluate(() => rsDiagnostics())).pageScripts).toEqual({ coding: 'not used yet', pacs: 'not used yet' });
  expect(errors).toEqual([]);
});

test('each way to one of the pages loads its script first', async ({ page }) => {
  const errors = await start(page, { hash: '#/coding' });                                  // a link that opens on CPT Coding
  await expect(page.locator('#page-coding.on #rvuref-results tr').first()).toBeAttached();
  expect(await state(page)).toEqual({ coding: 'loaded' });
  await page.evaluate(() => { window.__nav('dashboard'); window.__engine = window.codingScore; });
  await page.goBack();                                                                     // the browser's Back button
  await expect(page.locator('#page-coding')).toHaveClass(/\bon\b/);
  expect(await page.evaluate(() => window.__engine === window.codingScore)).toBe(true);    // not run again

  // the sidebar (the command palette calls nav() too, but lists none of these pages) and a redraw after a remote change, each from "not used yet"
  const fresh = () => page.evaluate(() => { window.__nav('dashboard'); for (const k in _rsFeatState) delete _rsFeatState[k];
    ['__codingEngineLoaded', '__pacsLoaded', 'codingScore', 'pacsOpenConnections'].forEach(k => { delete window[k]; }); });
  for (const [pg, want] of [['wrvu', { coding: 'loaded' }], ['peer-review', { coding: 'loaded' }], ['pacs', { pacs: 'loaded', coding: 'loaded' }], ['coding', { coding: 'loaded' }]]) {
    await fresh();
    await page.evaluate(pg => { document.querySelector(`.snav-item[data-pg="${pg}"]`).click(); }, pg);
    expect(await state(page), pg).toEqual(want);
    await expect(page.locator(`#page-${pg}`), pg).toHaveClass(/\bon\b/);
  }
  await fresh();
  await page.evaluate(() => { document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === 'page-pacs')); _refreshCurrentPage(); });
  expect(await state(page)).toEqual({ pacs: 'loaded', coding: 'loaded' });
  await expect(page.locator('.rs-feat-fail')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const role of ['admin', 'user']) {
  test(`every page opens without an error, and no control on it calls a coding or PACS function that is not there (${role})`, async ({ page }) => {
    const errors = await start(page, { role });
    const pages = await page.evaluate(() => [...new Set([...document.querySelectorAll('.snav-item[data-pg]')].filter(e => e.style.display !== 'none' && !(e.closest('.admin-only,.su-only')?.style.display === 'none')).map(e => e.dataset.pg))]);
    expect(pages.length).toBeGreaterThan(10);
    for (const pg of pages.filter(p => !(role === 'user' && p === 'vac-pick'))) {   // an admin page behind a visible link, as on rs-v153
      await navTo(page, pg);
      await page.waitForTimeout(60);
      expect(await page.evaluate(() => {
        const on = document.querySelector('.page.on'), out = [on.id];
        document.querySelectorAll('*').forEach(el => {
          const p = el.closest('.page'); if (p && p !== on) return;
          for (const a of el.attributes) if (/^on/.test(a.name)) for (const m of a.value.matchAll(/(?<![\w$.'"-])((?:coding|pacs|dict|rvu)[\w$]*)\s*\(/g)) if (typeof window[m[1]] !== 'function') out.push(m[1]);
        });
        return out;
      })).toEqual(['page-' + pg]);
    }
    expect([errors, page.__dialogs]).toEqual([[], []]);
  });
}

test('"Load from PACS" codes the report, and a report arriving by realtime is scored from the dashboard', async ({ page }) => {
  const errors = await start(page, { rtStatus: 'SUBSCRIBED' });
  await settled(page);
  expect(await state(page)).toEqual({});
  await page.evaluate(text => { window.__addReport('rep-live', { report_text: text }); window.__rtFire('rs_reports'); }, REPORT);
  await expect.poll(() => page.evaluate(() => window.__scored)).toEqual([['rep-live', '70450']]);
  expect(await state(page)).toEqual({ coding: 'loaded' });
  expect(await poll(page)).toBe('45 s');
  await navTo(page, 'coding');
  await page.evaluate(() => codingLoadFromPacs());
  await page.locator('#coding-pacs-list [data-uid="rep-live"]').click();
  await expect(page.locator('#coding-input')).toHaveValue(REPORT);
  await expect(page.locator('#page-coding')).toContainText('70450');
  expect(errors).toEqual([]);
});

test('the production content policy allows it, with eval blocked', async ({ page }) => {
  const errors = await start(page, { role: 'superuser', csp: true });
  expect(CSP).not.toContain('unsafe-eval');
  // From a page task: DevTools exempts the test driver's own evaluate call from the eval rule.
  const r = await page.evaluate(() => new Promise(res => setTimeout(() => {
    let ev; try { (0, eval)('1'); ev = 'allowed'; } catch (e) { ev = e.name; }
    ['coding', 'pacs'].forEach(window.__nav);
    res([ev, { ..._rsFeatState }, typeof codingScore, typeof pacsOpenConnections]);
  }, 0)));
  expect(r).toEqual(['EvalError', { coding: 'loaded', pacs: 'loaded' }, 'function', 'function']);
  expect(errors).toEqual([]);
});

test('a script that fails: a note with Try again on its own page, every other page works, diagnostics says why', async ({ page }) => {
  const errors = await start(page);
  await settled(page);
  await page.evaluate(() => {
    S.cfg = Object.assign(S.cfg || {}, { wdMax: 18, rest: 2, irDailyMaxYr: 30, irWkndMaxYr: 8 });
    const e = document.getElementById('rs-feat-coding-engine'), p = document.getElementById('rs-feat-pacs');
    window.__good = e.textContent; e.textContent = 'window.__codingEngineLoaded = true;\nthrow new Error("engine boom");';   // breaks part-way
    window.__pacs = p; window.__home = p.nextSibling; p.remove();                                                            // is not there at all
  });
  await navTo(page, 'coding');
  await expect(note(page, 'coding')).toContainText('CPT Coding did not load (');
  await expect(note(page, 'coding')).toContainText('engine boom');
  await expect(page.locator('#coding-input')).toBeHidden();                  // only the note: the page's buttons need the script
  await navTo(page, 'pacs');
  await expect(note(page, 'pacs')).toContainText('PACS Connections did not load (script rs-feat-pacs is missing from this page)');
  for (const [pg, sel] of [['wrvu', '#wrvu-body'], ['peer-review', '#peer-review-body'], ['dashboard', '#page-dashboard'], ['settings', '#sites-list']]) {
    await navTo(page, pg);
    await expect(page.locator(sel), pg).not.toBeEmpty();
    await expect(note(page, pg), pg).toHaveCount(0);
  }
  expect(await page.evaluate(() => { const el = document.getElementById('cfg-rest'); el.value = '3'; el.dispatchEvent(new Event('change')); return [S.cfg.rest, S.cfg.wdMax, S.cfg.irDailyMaxYr, S.cfg.irWkndMaxYr]; })).toEqual([3, 18, 30, 8]);
  const diag = (await page.evaluate(() => rsDiagnostics())).pageScripts;
  expect(diag.coding).toMatch(/^failed: .*engine boom/);
  expect(diag.pacs).toBe('failed: script rs-feat-pacs is missing from this page');
  expect(page.__dialogs).toEqual([]);                                        // no error alert: the note says it

  // Try again while still broken keeps one note; once repaired it loads and the page is back
  await navTo(page, 'coding');
  await note(page, 'coding').getByRole('button', { name: 'Try again' }).click();
  await expect(note(page, 'coding')).toHaveCount(1);
  await page.evaluate(() => { document.getElementById('rs-feat-coding-engine').textContent = window.__good; window.__home.parentNode.insertBefore(window.__pacs, window.__home); });
  await note(page, 'coding').getByRole('button', { name: 'Try again' }).click();
  await expect(note(page, 'coding')).toHaveCount(0);
  await expect(page.locator('#coding-input')).toBeVisible();
  expect(await page.evaluate(t => _reportWrvu(t, '2026-03-02').codes.map(c => c.code), REPORT)).toEqual(['70450']);
  await navTo(page, 'pacs');
  await expect(note(page, 'pacs')).toHaveCount(0);
  expect(await state(page)).toEqual({ coding: 'loaded', pacs: 'loaded' });
  expect(errors.filter(e => !/did not load|engine boom/.test(e))).toEqual([]);   // logged, as any error is
});

test('loading the scripts changes and saves nothing', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('rs.snap.lastPrune', String(Date.now())); } catch (_) {} });   // the daily prune is not due
  const errors = await start(page);
  await settled(page);
  await page.evaluate(async () => { triggerSave(); await _pushToSupabase(); });
  await page.waitForTimeout(1500);
  const snap = () => page.evaluate(() => [JSON.stringify(S), JSON.stringify(Object.entries({ ...localStorage }).sort()), window.__rsMockSupabase.__saveLog.length, _hasUnsavedChanges]);
  const before = await snap();
  expect(await page.evaluate(() => [_rsFeatureNow('coding'), _rsFeatureNow('pacs')])).toEqual([true, true]);
  await page.waitForTimeout(2500);                                           // past the save delay
  expect(await snap()).toEqual(before);
  expect(errors).toEqual([]);
});

test('a saved file keeps the scripts asleep and opens CPT Coding offline', async ({ page, context }, info) => {
  await start(page);
  await navTo(page, 'coding');                                               // used before saving: the file is the same
  const html = await page.evaluate(() => _buildSaveHTML());
  expect(html.match(/<script type="text\/plain" id="rs-feat-/g)).toHaveLength(3);
  expect(html).not.toContain('sourceURL=http');
  const file = info.outputPath('saved.html');
  fs.writeFileSync(file, html);
  await context.setOffline(true);
  page.__accept = true;                                                       // "Leave site?"
  await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#rs-private-reader')).toBeVisible();
  expect(await page.evaluate(() => { const before = typeof window.codingScore; nav('coding', null); return [before, typeof window.codingScore, _rsFeatState.coding]; })).toEqual(['undefined', 'function', 'loaded']);
});

/* ── The quiet poll ── */

test('empty practice, realtime not joined: one look at sign-in, then one every 10 minutes', async ({ page }) => {
  const errors = await start(page, { clock: true });
  await settled(page);
  expect([await poll(page), await calls(page)]).toEqual(['quiet', [1, 1]]);
  await page.clock.runFor(9 * 60_000);
  expect(await calls(page)).toEqual([1, 1]);
  await page.evaluate(() => window.__addReview('late'));
  await page.clock.runFor(61_000);
  await expect(badge(page)).toHaveText('1');                                  // found by the 10-minute look
  expect(await poll(page)).toBe('45 s');
  expect(errors).toEqual([]);
});

test('empty practice, realtime joined: no requests at all, a rejoin looks once, a review made meanwhile shows at once', async ({ page }) => {
  const errors = await start(page, { clock: true, rtStatus: 'SUBSCRIBED' });
  await settled(page);
  await page.clock.runFor(1000);
  await expect.poll(() => calls(page)).toEqual([2, 2]);                       // sign-in, and the join
  await page.clock.runFor(31 * 60_000);
  expect([await poll(page), await calls(page)]).toEqual(['quiet', [2, 2]]);
  await page.evaluate(() => { window.__rtStatus('CHANNEL_ERROR'); window.__rtStatus('SUBSCRIBED'); });
  await expect.poll(() => calls(page)).toEqual([3, 3]);
  expect(await poll(page)).toBe('quiet');
  await page.evaluate(() => { window.__rtStatus('CHANNEL_ERROR'); window.__addReview('missed'); });   // realtime does not replay it
  await page.clock.runFor(30_000);
  await expect(badge(page)).toHaveCount(0);
  await page.evaluate(() => window.__rtStatus('SUBSCRIBED'));
  await expect(badge(page)).toHaveText('1');
  expect(await poll(page)).toBe('45 s');
  expect(errors).toEqual([]);
});

test('a review arriving by realtime shows on the badge and starts the 45 s poll', async ({ page }) => {
  const errors = await start(page, { clock: true, rtStatus: 'SUBSCRIBED' });
  await settled(page);
  expect(await poll(page)).toBe('quiet');
  await page.evaluate(() => { window.__addReview('new'); window.__rtFire('rs_peer_reviews'); });
  await expect(badge(page)).toHaveText('1');
  expect(await poll(page)).toBe('45 s');
  expect(await state(page)).toEqual({});                                      // no page script needed for that
  expect(errors).toEqual([]);
});

test('with a report on file the 45 s poll runs as before; pending reviews give the badge and the sign-in note', async ({ page }) => {
  const errors = await start(page, { role: 'user', clock: true, reports: 1, myPending: 2 });
  await settled(page);
  await expect(badge(page)).toHaveText('2');
  await expect(page.locator('#rs-toast-host')).toContainText('You have 2 peer reviews to complete');
  const [r, v] = await calls(page);
  await page.clock.runFor(4 * 45_000 + 1000);
  await expect.poll(() => calls(page)).toEqual([r, v + 4]);
  expect(await poll(page)).toBe('45 s');
  expect(errors).toEqual([]);
});

for (const pg of ['wrvu', 'peer-review', 'coding', 'pacs']) {
  test(`empty practice: the 45 s poll runs while ${pg} is open and ends after it is closed`, async ({ page }) => {
    const errors = await start(page, { clock: true });
    await settled(page);
    expect(await poll(page)).toBe('quiet');
    await navTo(page, pg);
    expect(await poll(page)).toBe('45 s');
    await page.clock.runFor(1000);
    const v = (await calls(page))[1];
    await page.clock.runFor(2 * 45_000);
    await expect.poll(async () => (await calls(page))[1]).toBe(v + 2);
    await navTo(page, 'dashboard');
    await page.clock.runFor(46_000);
    await expect.poll(() => poll(page)).toBe('quiet');
    const c = await calls(page);
    await page.clock.runFor(5 * 60_000);
    expect(await calls(page)).toEqual(c);
    expect(errors).toEqual([]);
  });
}

test('tables that cannot be read keep the 45 s poll; it ends once both are read and empty', async ({ page }) => {
  await start(page, { clock: true, broken: true });
  await expect.poll(() => calls(page)).toEqual([1, 1]);
  await page.clock.runFor(2 * 45_000 + 1000);
  await expect.poll(() => calls(page)).toEqual([3, 3]);
  expect(await poll(page)).toBe('45 s');
  await page.evaluate(() => { window.__broken = false; });
  await page.clock.runFor(45_000);
  await expect.poll(() => poll(page)).toBe('quiet');
});

test('sign-out and a practice switch end the poll, the check and the channel; the next practice starts afresh', async ({ page }) => {
  const errors = await start(page, { role: 'superuser', rtStatus: 'SUBSCRIBED' });
  await settled(page);
  expect(await poll(page)).toBe('quiet');
  page.__accept = true;
  await page.evaluate(async () => { const other = JSON.stringify({ ...S, savedAt: new Date().toISOString() }); _pullFromSupabase = async () => JSON.parse(other); await switchPractice('second', 'Second Practice'); });
  await settled(page);
  expect(await page.evaluate(() => window.__channels.filter(c => /^rs-reports-/.test(c.name)).map(c => c.name + (c.gone ? ' gone' : '')))).toEqual(['rs-reports-main gone', 'rs-reports-second']);
  await page.evaluate(() => window.__real.logout());
  const out = { timer: null, quiet: false, known: null, rt: null, channel: null, open: 0 };
  const now = () => page.evaluate(() => ({ timer: _rsPollTimer, quiet: _rsQuiet, known: _rsRowsKnown, rt: _rsRtStatus, channel: _rsReportsChannel, open: window.__channels.filter(c => /^rs-reports-/.test(c.name) && !c.gone).length }));
  expect(await now()).toEqual(out);
  const c = await calls(page);
  await page.evaluate(() => window.__channels.forEach(ch => ch.cbs.forEach(cb => cb('CLOSED') || cb('SUBSCRIBED'))));   // late answers of the old channels
  expect([await now(), await calls(page)]).toEqual([out, c]);
  await page.evaluate(() => window.__signIn('user'));
  await settled(page);
  expect(await poll(page)).toBe('quiet');
  expect(errors).toEqual([]);
});

/* ── The drive-time refresh ── */

test('the 30-minute drive-time refresh runs only for an administrator with a Maps key in this browser', async ({ page }) => {
  const errors = await start(page, { clock: true });
  await page.evaluate(() => { _startAutoRefreshTrafficLoop = window.__real.traffic; });   // the helpers' no-op goes
  const on = () => page.evaluate(() => _autoTrafficCheckTimer !== null);
  const again = role => page.evaluate(async r => { await window.__real.logout({ forced: true, noSave: true }); await window.__signIn(r); }, role);
  await again('admin');
  expect(await on()).toBe(false);                                             // no key
  await page.evaluate(() => _setGMapsKey('e2e-not-a-real-key'));
  expect(await on()).toBe(true);                                              // saving one starts it
  await again('user');
  await page.evaluate(() => localStorage.setItem(_GMAPS_KEY_LS, 'e2e-not-a-real-key'));
  await again('user');
  expect(await on()).toBe(false);                                             // a physician
  await page.evaluate(() => window.__real.logout());
  await page.evaluate(async () => { localStorage.setItem(_GMAPS_KEY_LS, 'e2e-not-a-real-key'); await window.__signIn('admin'); });
  expect(await on()).toBe(true);
  expect(errors).toEqual([]);
});

/* ── Leftovers of rs-v153 ── */

test('phone, list mode: My Schedule lists only your own events, the DR and IR calendars list everyone, and the list rests', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await start(page, { role: 'user' });
  await page.evaluate(() => {
    const ym = fmtDate(new Date()).slice(0, 7); let sat = ym + '-01'; while (parseDateLocal(sat).getDay() !== 6) sat = addDays(sat, 1);
    _isRestoring = true;
    S.drShifts = [2, 3, 4].map(p => ({ id: 900 + p, physId: p, date: ym + '-1' + p, shift: '1st', site: 'Alpha', sub: '' }));
    S.irShifts = [{ id: 910, physId: 3, date: ym + '-16', shift: '1st', site: 'Alpha', irGroup: 'North' }];
    S.irCalls = [{ id: 911, physId: 4, date: ym + '-17', callType: 'daily', irGroup: 'North' }];
    S.weekendCalls = [{ id: 920, physId: 2, satDate: sat, sunDate: addDays(sat, 1), covDay: addDays(sat, 1) }, { id: 921, physId: 3, satDate: sat, sunDate: addDays(sat, 1) }];
    S.holidays = [{ id: 930, physId: 4, date: ym + '-18', name: 'Test Day' }];
    S.vacations = [{ id: 940, physId: 3, type: 'Vacation', start: ym + '-20', end: ym + '-20' }];
    _isRestoring = false; _markDateIdxDirty();
  });
  const who = {}, redraws = {};
  for (const pg of ['my-schedule', 'dr-cal', 'ir-cal']) {
    await page.locator('#app').evaluate((_, pg) => { document.body.setAttribute('data-cal-mode', 'list'); window.__nav(pg); }, pg);
    await expect(page.locator(`#page-${pg} .rs-cal-list`).first()).toBeVisible();
    await page.waitForTimeout(400);
    [who[pg], redraws[pg]] = await page.evaluate(async () => {
      let n = 0; const real = _renderCalendarListView; _renderCalendarListView = function () { n++; return real.apply(this, arguments); };
      await new Promise(r => setTimeout(r, 1000)); _renderCalendarListView = real;
      const txt = document.querySelector('.page.on .rs-cal-list').textContent;
      return [[2, 3, 4].map(p => txt.split('Doc' + p).length - 1), n];
    });
  }
  expect(who).toEqual({ 'my-schedule': [2, 0, 0], 'dr-cal': [2, 5, 3], 'ir-cal': [2, 5, 3] });   // own: one shift and the Sunday held
  for (const pg in redraws) expect(redraws[pg], pg).toBeLessThan(4);           // rs-v153 redrew it without end, about 100 times a second
  // and a change still shows
  await page.evaluate(() => { S.drShifts.push({ id: 999, physId: 2, date: fmtDate(new Date()).slice(0, 7) + '-25', shift: 'Home', site: 'Alpha', sub: '' }); _markDateIdxDirty(); window.__nav('my-schedule'); });
  await expect(page.locator('#page-my-schedule .rs-cal-list').first()).toContainText('Home Shift @ Alpha');
  expect(errors).toEqual([]);
});

for (const mode of ['list', 'grid']) {
  test(`phone, ${mode} mode: a swipe, Today, J / K and a month from the palette show the month in the box`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), page = await ctx.newPage();
    await page.clock.setFixedTime(new Date(2027, 2, 10, 9));                      // March 10, 2027
    const errors = await start(page, { role: 'user' });
    await page.evaluate(mode => {
      document.body.setAttribute('data-cal-mode', mode);
      _isRestoring = true;
      S.sites = ['MarchSite', 'AprilSite', 'JuneSite'].map(name => ({ name, irGroup: 'North', irAnchors: [], irFillins: [] }));
      Object.assign(S.physicians[0], { role: 'MIXED', irFte: 1, irGroup: 'North' });
      S.drShifts = [['2027-03-15', 'MarchSite'], ['2027-04-15', 'AprilSite'], ['2027-06-15', 'JuneSite']].map(([date, site], i) => ({ id: 1 + i, physId: 2, date, shift: '1st', site, sub: '' }));
      S.irShifts = S.drShifts.map(s => ({ ...s, id: s.id + 10, date: s.date.slice(0, 8) + '17', irGroup: 'North' }));
      _isRestoring = false; _markDateIdxDirty();
      window.__swipe = dx => {
        const el = document.querySelector('.page.on .pg-title') || document.querySelector('.page.on'), t = x => [new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 })];
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: t(200), changedTouches: t(200) })); el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: t(200 + dx) }));
      };
    }, mode);
    for (const [pg, id] of [['my-schedule', 'my-mo'], ['dr-cal', 'drc-mo'], ['ir-cal', 'irc-mo']]) {
      const shown = () => page.evaluate(([id, mode]) => {
        const t = [...document.querySelectorAll(mode === 'list' ? '.page.on .rs-cal-list' : '.page.on .cal-grid, .page.on .cal-grid-ir, .page.on .calmo')].map(l => l.innerHTML).join('');
        return document.getElementById(id).value + ' ' + ['March', 'April', 'June'].filter(m => t.includes(m + 'Site')).join('+');
      }, [id, mode]);
      const sees = (what, how) => expect.poll(shown, { message: `${pg}: ${how}`, timeout: 3000 }).toBe(what);
      await page.evaluate(pg => window.__nav(pg), pg);
      await sees('2027-03 March', 'opened');
      await page.evaluate(() => window.__swipe(-140)); await sees('2027-04 April', 'swipe left');
      await page.evaluate(() => window.__swipe(140)); await sees('2027-03 March', 'swipe right');
      await page.keyboard.press('k'); await sees('2027-04 April', 'K');
      await page.evaluate(() => jumpToToday()); await sees('2027-03 March', 'Today');
      await page.keyboard.press('k'); await sees('2027-04 April', 'K again');
      await page.keyboard.press('j'); await sees('2027-03 March', 'J');
      if (pg !== 'dr-cal') continue;
      await page.evaluate(() => { openCommandPalette(); _cpItems.find(i => i.name === 'Jun 2027').run(); closeCommandPalette(); }); await sees('2027-06 June', 'palette');
      await page.evaluate(() => jumpToToday()); await sees('2027-03 March', 'Today after the palette');
    }
    // A month picked by hand draws the page once, as before; nothing was changed or saved on the way.
    expect(await page.evaluate(() => { let n = 0; const real = renderIRCal; renderIRCal = () => { n++; real(); }; const e = document.getElementById('irc-mo'); e.value = '2027-04'; jumpToToday(); renderIRCal = real; return [n, _hasUnsavedChanges]; })).toEqual([1, false]);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('a half weekend counts as the day held: digest, .ics, dashboard and the booking check', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 2, 6, 9));                     // Saturday, March 6, 2027
  const errors = await start(page, { role: 'user' });
  const r = await page.evaluate(async () => {
    const out = {}, put = w => { _isRestoring = true; S.weekendCalls = w; _isRestoring = false; _markDateIdxDirty(); };
    const sat = '2027-03-06', sun = '2027-03-07', wk = (id, physId, o) => ({ id, physId, satDate: sat, sunDate: sun, wshift: 'day', sub: 'Body', site: 'Alpha', ...o });
    put([wk(1, 2, { covDay: sun }), wk(2, 3, { covDay: sat }), wk(3, 4)]);
    const digest = p => JSON.stringify(_pubBuildDigest(p, '2027-03-01', '2027-03-31', { weekend: true })).match(/2027-03-0\d/g);
    out.digest = [2, 3, 4].map(p => [...new Set(digest(p) || [])].sort().join(' '));
    const ics = []; const RealBlob = Blob; window.Blob = function (a, b) { ics.push(a.join('')); return new RealBlob(a, b); };
    HTMLAnchorElement.prototype.click = () => {};
    [2, 3, 4].forEach(exportPhysicianICal); window.Blob = RealBlob;
    out.ics = ics.map(t => t.match(/DT(START|END);VALUE=DATE:\d+/g).map(x => x.slice(-4)).join('-'));   // the end day is not included
    const next = p => { CU.physId = p; renderDash(); return document.querySelector('#page-dashboard .rs-role-sub').textContent; };
    out.next = [2, 3, 4].map(next);
    out.books = [2, 3, 4].map(p => [sat, sun].map(d => _physBookingsOnDate(p, d).length).join(''));
    // The weekend builder: a half weekend keeps its holder out of that weekend, as before.
    _isRestoring = true; S.wkndNeeds = { Body: { day: 1, swing: 3 } };
    put([wk(2, 3, { covDay: sat })]);
    out.plan = _wkndPlanRange(sat, sun).plan.map(a => a.physId).sort();
    put([wk(2, 3)]);
    out.planFull = _wkndPlanRange(sat, sun).plan.map(a => a.physId).sort();
    return out;
  });
  expect(r.digest).toEqual(['2027-03-07', '2027-03-06', '2027-03-06 2027-03-07']);
  expect(r.ics).toEqual(['0307-0308', '0306-0307', '0306-0308']);
  expect(r.books).toEqual(['01', '10', '11']);
  expect(r.next).toEqual(['2027-03-07', '2027-03-06', '2027-03-06'].map(d => `Next assignment is ${d}.`));
  expect([r.plan, r.planFull]).toEqual([[2, 4], [2, 4]]);
  expect(errors).toEqual([]);
});
