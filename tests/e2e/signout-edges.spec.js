// Sign-out edges across tabs and people, from the independent check of rs-v155 (fixed in rs-v156): every tab hears a
// sign-out (SIGNED_OUT / 'rs.signout' / a cleared storage), and nothing of one person is left for the next.
// Real vendored supabase-js; every request to a non-local host is answered by the fake auth / REST server below
// (the rig() of cross-tab-signout.spec.js, extended: aal per session, a refresh endpoint that can be unreachable,
// a save RPC that can answer 401 "JWT expired", MFA enroll, requests tagged by tab, per-tab delays).
// Synthetic people and data only. "OK" tests passed on rs-v155 already; the others failed there. Each says what
// rs-v154 did (run against a copy of 6474a8e outside the worktree).
const { test, expect } = require('@playwright/test');

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const unb64 = s => { try { return JSON.parse(Buffer.from(s, 'base64url').toString()); } catch (_) { return null; } };
const now = () => Math.floor(Date.now() / 1000);
const note = a => { test.info().annotations.push(a); console.log(`[note] ${test.info().title.slice(0, 14)} ${a.type}: ${a.description}`); };
const PEOPLE = {
  x: { id: 'u1', aud: 'authenticated', email: 'x@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Xa', last: 'One' } },
  y: { id: 'u2', aud: 'authenticated', email: 'y@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Yo', last: 'Two' } },
  z: { id: 'u3', aud: 'authenticated', email: 'z@other.example', app_metadata: { role: 'user', practiceId: 'p2' }, user_metadata: { first: 'Zed', last: 'Three' } },   // another practice
};
const PW = 'Synthetic-Only-1!';
const SECRET = 'SYNTHETICTOTPSECRETX7Q';

async function rig(context, page) {
  const net = { tokenDown: false, rpc401: false, slow: () => 0, log: [], logouts: [], saves: [], dead: new Set(), n: 0, row: null, names: new Map() };
  const tokens = new Map();                                                        // refresh token -> { who, sid, aal, next, at }
  net.session = (who, refresh, { exp = now() + 3600, sid = 'sid-' + refresh, aal = 'aal2' } = {}) => {
    if (!tokens.has(refresh)) tokens.set(refresh, { who, sid, aal, next: null, at: 0 });
    const t = tokens.get(refresh);
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PEOPLE[who].id, exp, aal: t.aal, amr: [], session_id: t.sid, role: 'authenticated', n: ++net.n })}.sig`,
      refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: PEOPLE[who] };
  };
  const bearer = q => { const a = (q.headers().authorization || '').split(' ')[1] || ''; const p = unb64(a.split('.')[1] || ''); return p && p.session_id ? p : null; };
  const tabOf = q => { try { return net.names.get(q.frame().page()) || '?'; } catch (_) { return '?'; } };
  await context.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await context.routeWebSocket(/.*/, () => {});                                   // opens, and never answers
  await context.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()), jwt = bearer(q), p = u.pathname, tab = tabOf(q);
    net.log.push({ p, m: q.method(), sid: jwt && jwt.session_id, sub: jwt && jwt.sub, tab, t: Date.now() });
    if (!/supabase\.co$/.test(u.hostname)) return r.abort('internetdisconnected');
    const ms = net.slow(p, tab, jwt); if (ms) await new Promise(x => setTimeout(x, ms));
    if (net.fail && net.fail(p, tab, jwt)) return r.abort('internetdisconnected');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
    if (/\/auth\/v1\/logout/.test(p)) {                                            // global (the client's default): every session of that person
      const scope = u.searchParams.get('scope') || 'global';
      net.logouts.push({ sid: jwt && jwt.session_id, sub: jwt && jwt.sub, scope, tab });
      if (jwt) for (const [, t] of tokens) if (scope === 'local' ? t.sid === jwt.session_id : PEOPLE[t.who].id === jwt.sub) net.dead.add(t.sid);
      return r.fulfill({ status: 204, headers: cors }).catch(() => {});
    }
    if (/\/auth\/v1\/token/.test(p)) {
      const body = JSON.parse(q.postData() || '{}');
      if (u.searchParams.get('grant_type') === 'password') {
        const who = Object.keys(PEOPLE).find(k => PEOPLE[k].email === body.email);
        return who && body.password === PW ? json(net.session(who, `pw-${who}-${net.n + 1}`)) : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
      }
      if (net.tokenDown) return r.abort('internetdisconnected');                   // the auth server cannot be reached (a retryable failure)
      const t = tokens.get(body.refresh_token);
      if (!t || net.dead.has(t.sid)) return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }, 400);
      if (t.next) {                                                                // GoTrue: a reuse within 10 s gets the active token, later ends the session
        let a = body.refresh_token; while (tokens.get(a).next) a = tokens.get(a).next;
        if (Date.now() - t.at < 10000) return json(net.session(t.who, a, { sid: t.sid, aal: t.aal }));
        net.dead.add(t.sid);
        return json({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }, 400);
      }
      t.next = `${body.refresh_token}+`; t.at = Date.now();
      return json(net.session(t.who, t.next, { sid: t.sid, aal: t.aal }));
    }
    if (/\/auth\/v1\/factors$/.test(p) && q.method() === 'POST') {                 // mfa.enroll (TOTP): a synthetic secret
      return json({ id: 'f-new', type: 'totp', friendly_name: '', totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', secret: SECRET, uri: 'otpauth://totp/synthetic' } });
    }
    if (/\/auth\/v1\/user/.test(p)) {
      if (!jwt) return json({ code: 401, msg: 'no session' }, 401);
      if (net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      return json(Object.values(PEOPLE).find(x => x.id === jwt.sub));
    }
    if (/\/rpc\/rs_(patch|save)_practice_cas/.test(p) && net.rpc401) return json({ code: 'PGRST301', details: null, hint: null, message: 'JWT expired' }, 401);
    if (/\/rpc\/rs_patch_practice_cas/.test(p)) return json({ code: 'PGRST202', message: 'Could not find the function public.rs_patch_practice_cas in the schema cache' }, 404);
    if (/\/rpc\/rs_save_practice_cas/.test(p)) {                                   // the anon key may not save (as the real grant)
      if (!jwt) return json({ code: '42501', message: 'permission denied for function rs_save_practice_cas' }, 401);
      const a = JSON.parse(q.postData() || '{}');
      net.saves.push({ sid: jwt.session_id, sub: jwt.sub, data: a.p_data, tab });
      if (+new Date(a.p_expected_saved_at) !== +new Date(net.row.saved_at)) return json({ ok: false, conflict: true, current_saved_at: net.row.saved_at });
      const at = new Date().toISOString(); net.row = { id: 'main', data: a.p_data, saved_at: at };
      return json({ ok: true, saved_at: at });
    }
    if (/\/rest\/v1\/radscheduler$/.test(p) && q.method() === 'GET') return /vnd.pgrst.object/.test(q.headers().accept || '') ? json(net.row) : json([net.row]);
    return json(q.method() === 'GET' ? [] : {});
  });
  net.open = async (p, name) => {
    if (name) net.names.set(p, name);
    await p.goto('/index.html?e2e=real', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  };
  await net.open(page, 'rig');
  await page.waitForTimeout(400);
  const at = '2026-12-01T10:00:00.000Z';
  net.row = await page.evaluate(at => {
    S.physicians = [{ id: 1, first: 'T', last: 'Dray', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } },
      { id: 2, first: 'T', last: 'Nash', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } }];
    return { id: 'main', data: JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users: [], savedAt: at, _schemaVersion: _SCHEMA_VERSION })), saved_at: at };
  }, at);
  net.store = (p, who, refresh, o) => p.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), net.session(who, refresh, o));
  net.state = p => p.evaluate(() => { const shown = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    let stored = null; try { stored = JSON.parse(localStorage.getItem('radscheduler-auth') || 'null'); } catch (_) {}
    return { auth: shown('auth'), app: shown('app'), user: CU ? CU.email : null, stored: stored ? stored.user.email : null }; });
  net.tab = async (name, p = null) => {                                            // a tab opened from the stored sign-in
    p = p || await context.newPage(); await net.open(p, name);
    await expect.poll(() => net.state(p), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
    await p.waitForTimeout(500);
    return p;
  };
  net.blank = async name => { const p = await context.newPage(); await net.open(p, name); await p.waitForTimeout(400); return p; };   // a tab on the sign-in page
  net.formSignIn = async (p, who) => {                                             // the sign-in form, as a person uses it
    await p.fill('#li-email', PEOPLE[who].email); await p.fill('#li-pw', PW);
    await p.locator('#af-login .abtn').first().click();
  };
  net.signOut = p => p.getByRole('button', { name: 'Sign Out' }).click();
  return net;
}
const IN = who => ({ auth: false, app: true, user: PEOPLE[who].email });
const OUT = { auth: true, app: false, user: null };

test('after a sign-out (here from another tab) the sign-in page holds no password', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const A = await net.blank('A');
  await net.formSignIn(A, 'x');                                                    // typed, not saved by the browser
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(IN('x'));
  const B = await net.tab('B');
  await net.signOut(B);                                                            // X signs out (in the other tab) and walks away
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(OUT);
  const left = await A.evaluate(() => ({ email: document.getElementById('li-email').value, pwLength: document.getElementById('li-pw').value.length }));
  note({ type: 'left on the sign-in page of tab A', description: JSON.stringify(left) });
  await A.locator('#af-login .abtn').first().click();                              // the next person at the workstation: one click
  await A.waitForTimeout(3000);
  const after = await net.state(A);
  note({ type: 'after one click on Sign In', description: JSON.stringify(after) });
  // rs-v155 and rs-v154: { pwLength: 17 } and the click opens the schedule as x@example.com (no password typed).
  expect({ pwLength: left.pwLength, oneClickOpensAs: after.user }).toEqual({ pwLength: 0, oneClickOpensAs: null });
});

test('the same in one tab: sign in with the form, Sign Out - the password field is empty', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const A = await net.blank('A');
  await net.formSignIn(A, 'x');
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(IN('x'));
  await net.signOut(A);
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(OUT);
  const pw = await A.evaluate(() => document.getElementById('li-pw').value);
  expect(pw === 'Synthetic-Only-1!' ? 'the password' : pw).toBe('');                           // rs-v155 and rs-v154: the password
});

test('OK: the sign-in form and its own SIGNED_IN in the same tab start the app once (one practice-row read with the session)', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const A = await net.blank('A');
  const t0 = Date.now();
  await net.formSignIn(A, 'x');
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(IN('x'));
  await A.waitForTimeout(3000);
  const reads = net.log.filter(l => l.tab === 'A' && l.t >= t0 && l.sid && /\/rest\/v1\/radscheduler$/.test(l.p) && l.m === 'GET').length;
  const pracs = net.log.filter(l => l.tab === 'A' && l.t >= t0 && l.sid && /\/rest\/v1\/practices$/.test(l.p)).length;
  note({ type: 'row reads / practices reads in tab A', description: `${reads} / ${pracs}` });
  expect({ reads, pracs }).toEqual({ reads: 1, pracs: 1 });
});

test("the \"sign-in has expired\" question, answered OK after a colleague signed in in another tab, leaves the colleague signed in", async ({ context, page }) => {
  test.setTimeout(150000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab('A', page), B = await net.tab('B');
  let held = null, asked = 0;
  B.on('dialog', d => { asked++; if (!held) held = d; else d.dismiss().catch(() => {}); });   // the tab is in the background: the question waits there
  net.rpc401 = true; net.tokenDown = true;                                         // the save answers 401 and the auth server cannot be reached
  await B.evaluate(() => { S.physicians[0].last = 'Edited-in-B'; triggerSave(); });
  await expect.poll(() => !!held, { timeout: 60000 }).toBe(true);                 // ~27 s: the client retries the refresh for half a minute
  note({ type: 'question in tab B', description: held.message().split('\n')[0] });
  net.rpc401 = false; net.tokenDown = false;                                       // the network is fine again
  await net.signOut(A);                                                            // in the tab in use: sign out, and a colleague signs in
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(OUT);
  await net.formSignIn(A, 'y');
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject({ ...IN('y'), stored: 'y@example.com' });
  await A.evaluate(() => { S.physicians[1].last = 'Edited-by-Y'; triggerSave(); });   // the colleague is working (saved 1.5 s later)
  const tAccept = Date.now();
  await held.accept();                                                             // back in tab B: "OK: sign out now and sign in again"
  await A.waitForTimeout(8000);
  note({ type: 'requests after OK', description: JSON.stringify(net.log.filter(l => l.t >= tAccept).map(l => `${l.tab} ${l.m} ${l.p} ${l.sub || '-'} +${l.t - tAccept}`)) });
  const yLogouts = net.logouts.filter(l => l.sub === PEOPLE.y.id);
  note({ type: 'logouts sent for the colleague', description: JSON.stringify(yLogouts) });
  note({ type: 'tab A after', description: JSON.stringify(await net.state(A)) });
  // rs-v155: tab B's OK runs doLogout({forced, noSave}) - not "elsewhere" - before the queued sign-out / SIGNED_IN events
  // of the hold: _endSession(false) sends /logout (here with the old session the held tab still reads; with a fresh read
  // it would be the colleague's, scope global), the client then removes what is stored - the colleague's session -
  // and broadcasts SIGNED_OUT, and 'rs.signout' is written: tab A is signed out with noSave and the edit is lost.
  // rs-v154: the same OK removed the colleague's session too; tab A (opened from the stored sign-in, deaf) stayed on
  // screen as Y and its saves went out with no session (refused): the edit was lost the same way.
  note({ type: 'questions asked in tab B', description: String(asked) });
  expect({ yLogouts, tabA: await net.state(A), colleaguesEdit: net.saves.some(s => /Edited-by-Y/.test(s.data)) ? 'saved' : 'lost' })
    .toEqual({ yLogouts: [], tabA: { ...IN('y'), stored: 'y@example.com' }, colleaguesEdit: 'saved' });
});

test("an administrator's MFA step-up (the authenticator secret, the gate) goes with the sign-out", async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1', { aal: 'aal1' });                              // signed in with the password only: admin tools wait for MFA
  const A = await net.tab('A', page), B = await net.tab('B');
  await expect(B.locator('#rs-admin-mfa-gate')).toBeVisible({ timeout: 5000 });
  await B.evaluate(() => { window.alert = () => {}; _mfaEnrollTotp(); });          // "Enroll authenticator": QR code + secret
  await expect(B.getByText(SECRET)).toBeVisible({ timeout: 5000 });
  await net.signOut(A);
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject(OUT);
  const look = p => p.evaluate(secret => {
    const vis = e => !!e && [e, ...e.querySelectorAll('*')].some(x => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
    const over = [...document.body.children].filter(e => !/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(e.tagName) && !/^(app|auth|session-restore-overlay|loading-overlay|rs-toast-host|rs-save-dot|rs-conn-dot)$/.test(e.id) && vis(e) && e.textContent.trim())
      .map(e => (e.id || e.tagName) + ': ' + e.textContent.trim().replace(/\s+/g, ' ').slice(0, 60));
    return { secretShown: [...document.querySelectorAll('div')].some(d => d.textContent === secret && d.getClientRects().length), gate: vis(document.getElementById('rs-admin-mfa-gate')), over };
  }, SECRET);
  const signedOut = await look(B);
  note({ type: 'tab B, signed out', description: JSON.stringify(signedOut) });
  await net.formSignIn(A, 'y');                                                    // a colleague signs in at the same computer; tab B follows
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject(IN('y'));
  await B.waitForTimeout(1000);
  const colleague = await look(B);
  note({ type: "tab B, the colleague's app", description: JSON.stringify(colleague) });
  // rs-v155: both true in both states. rs-v154: fails one step earlier - tab B (opened from the stored sign-in) never
  // heard the sign-out; a tab that started on the sign-in page went through the same _endSession and kept both.
  expect({ signedOut: [signedOut.secretShown, signedOut.gate], colleague: colleague.secretShown }).toEqual({ signedOut: [false, false], colleague: false });
});

test('one person\'s "last changes were not saved" notice is gone by the time the next person signs out', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab('A', page), B = await net.tab('B');
  await B.evaluate(() => { S.physicians[0].last = 'Edited-in-B'; triggerSave(); });   // an edit, 1.5 s before its save
  await net.signOut(A);                                                            // X signs out in the other tab at once
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject(OUT);
  const xNotice = await B.locator('#aerr').textContent();
  note({ type: 'tab B notice for X', description: xNotice });
  await net.formSignIn(A, 'y');                                                    // the colleague works, saves nothing, signs out
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject(IN('y'));
  await net.signOut(A);
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject(OUT);
  const shown = await B.locator('#aerr').isVisible() ? await B.locator('#aerr').textContent() : '';
  note({ type: "tab B notice after the colleague's sign-out", description: shown });
  expect(xNotice).toContain('last changes were saved');
  expect(shown).toBe('');                                                          // rs-v155: X's notice, shown to the colleague
  // rs-v154: fails earlier (tab B never heard the sign-out); a tab that started on the sign-in page kept it the same way.
});

test("a tab still loading the practice when the person signs out and a colleague signs in opens as the colleague", async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await page.close();                                                              // only the two tabs below
  const A = await net.blank('A'), B = await net.blank('B');
  const before = await B.evaluate(() => ({ physicians: S.physicians.length, nextId: S.nextId }));
  // Tab B reads the practice slowly (a large row on a slow link) when it follows X's sign-in.
  net.slow = (p, tab, jwt) => (tab === 'B' && jwt && jwt.sub === PEOPLE.x.id && /\/rest\/v1\/radscheduler$/.test(p) ? 9000 : 0);
  await net.formSignIn(A, 'x');
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(IN('x'));
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject({ user: 'x@example.com' });   // B follows, and waits for the row
  await A.waitForTimeout(500);
  await net.signOut(A);
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(OUT);
  await net.formSignIn(A, 'y');
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject(IN('y'));
  await expect.poll(() => B.evaluate(() => CU && CU.email), { timeout: 20000 }).toBe('y@example.com');
  await B.waitForTimeout(10000);                                                   // the old read has answered long since
  await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));   // the colleague looks at tab B
  await B.waitForTimeout(2000);
  const st = await net.state(B);
  const r = await B.evaluate(() => ({ physicians: S.physicians.length, conflict: !!_saveConflict, leaderTimers: !!_leaderHbTimer || !!_leaderCheckTimer, saveText: (document.getElementById('save-indicator') || {}).textContent || '' }));
  const ySaves = net.saves.filter(s => s.tab === 'B').map(s => ({ sub: s.sub, physicians: (JSON.parse(s.data).physicians || []).length }));
  note({ type: 'tab B', description: JSON.stringify({ before, ...st, ...r, ySaves, rowPhysiciansAfter: JSON.parse(net.row.data).physicians.length }) });
  // rs-v155 (and rs-v154, which had no check at all): Y's SIGNED_IN finds launchApp still running for X and is dropped
  // (re-entrance guard); X's launchApp then goes on with CU = Y (the new check only asks "is CU set?"): its row read
  // answers null (the practice generation changed), it sends the blank tab's seed as a first-run save (refused by the
  // compare-and-swap), starts leader election - and the sign-in page stays, with CU set, so no later SIGNED_IN opens it.
  expect({ auth: st.auth, app: st.app, user: st.user }).toEqual({ auth: false, app: true, user: 'y@example.com' });
});

test('/reset?full=1 in one tab signs out every other open tab', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab('A', page);
  const R = await context.newPage(); net.names.set(R, 'R');
  await R.goto('/reset.html?full=1', { waitUntil: 'domcontentloaded' });
  await expect(R.getByText('Signed out.', { exact: false })).toBeVisible({ timeout: 20000 });
  await A.waitForTimeout(3000);
  const st = await net.state(A);
  note({ type: 'tab A after /reset?full=1 in another tab', description: JSON.stringify(st) });
  // rs-v155: localStorage.clear() fires a storage event with key null; _wireAuthEvents listens for 'rs.signout' only.
  // rs-v154: the same.
  expect(st).toMatchObject({ ...OUT, stored: null });
});
