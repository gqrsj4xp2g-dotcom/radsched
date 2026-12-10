// From the independent check of rs-v156 (184fbc9), fixed in rs-v157: the reset link and sign-out follow-ups.
// Real vendored supabase-js; every request to a non-local host is answered by the fake auth / REST server below (the
// rig() of cross-tab-signout.spec.js, extended: requests tagged by tab, per-tab delays, an optional GoTrue rule that a
// person with a verified MFA factor needs an aal2 session to change the password, and a same-password check).
// Synthetic people and data only. No real sign-in, no real credentials, nothing leaves the machine.
// On rs-v156 the Settings, SSO-error and phone tests fail; on rs-v155 those pass and the Clear-Site-Data, MFA re-check,
// cancelled-reset, phone and loading-tab ones fail (what rs-v156 fixed). The administrator-with-MFA reset is in
// reset-links.spec.js. The last test only records what CU is.
const { test, expect } = require('@playwright/test');

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const unb64 = s => { try { return JSON.parse(Buffer.from(s, 'base64url').toString()); } catch (_) { return null; } };
const now = () => Math.floor(Date.now() / 1000);
const note = a => { test.info().annotations.push(a); console.log(`[note] ${test.info().title.slice(0, 8)} ${a.type}: ${a.description}`); };
const PEOPLE = {
  x: { id: 'u1', aud: 'authenticated', email: 'x@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Xa', last: 'One' },
       factors: [{ id: 'f-x', factor_type: 'totp', status: 'verified' }] },          // an administrator with MFA, as the app requires
  y: { id: 'u2', aud: 'authenticated', email: 'y@example.com', app_metadata: { role: 'user', practiceId: 'main' }, user_metadata: { first: 'Yo', last: 'Two' } },
  z: { id: 'u3', aud: 'authenticated', email: 'z@example.com', app_metadata: { role: 'user', practiceId: 'main' }, user_metadata: { first: 'Zed', last: 'Three' } },
};
const PW = 'Synthetic-Only-1!';

async function rig(context, page) {
  const net = { off: false, slow: () => 0, log: [], logouts: [], saves: [], refused: [], pwSets: [], pwRefused: [], dead: new Set(), n: 0, row: null,
    rpc401: false, aal2Rule: false, names: new Map(), pw: {} };
  const tokens = new Map();                                                        // refresh token -> { who, sid, aal, next, at }
  net.session = (who, refresh, exp = now() + 3600, sid = 'sid-' + refresh, aal = 'aal2') => {
    if (!tokens.has(refresh)) tokens.set(refresh, { who, sid, aal, next: null, at: 0 });
    const t = tokens.get(refresh);
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PEOPLE[who].id, exp, aal: t.aal, amr: [], session_id: t.sid, role: 'authenticated', n: ++net.n })}.sig`,
      refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: PEOPLE[who] };
  };
  const whoOf = sub => Object.keys(PEOPLE).find(k => PEOPLE[k].id === sub);
  const bearer = q => { const a = (q.headers().authorization || '').split(' ')[1] || ''; const p = unb64(a.split('.')[1] || ''); return p && p.session_id ? p : null; };
  const tabOf = q => { try { return net.names.get(q.frame().page()) || '?'; } catch (_) { return '?'; } };
  await context.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await context.routeWebSocket(/.*/, () => {});                                   // opens, and never answers
  await context.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()), jwt = bearer(q), p = u.pathname, tab = tabOf(q);
    net.log.push({ p, m: q.method(), sid: jwt && jwt.session_id, sub: jwt && jwt.sub, tab, t: Date.now() });
    if (net.off || !/supabase\.co$/.test(u.hostname)) return r.abort('internetdisconnected');
    const ms = net.slow(p, tab, jwt); if (ms) await new Promise(x => setTimeout(x, ms));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
    if (/\/auth\/v1\/logout/.test(p)) {
      const scope = u.searchParams.get('scope') || 'global';
      net.logouts.push({ sid: jwt && jwt.session_id, sub: jwt && jwt.sub, scope, tab });
      if (jwt) for (const [, t] of tokens) if (scope === 'local' ? t.sid === jwt.session_id : PEOPLE[t.who].id === jwt.sub) net.dead.add(t.sid);
      return r.fulfill({ status: 204, headers: cors }).catch(() => {});
    }
    if (/\/auth\/v1\/token/.test(p)) {
      const body = JSON.parse(q.postData() || '{}');
      if (u.searchParams.get('grant_type') === 'password') {
        const who = Object.keys(PEOPLE).find(k => PEOPLE[k].email === body.email);
        return who && body.password === (net.pw[who] || PW) ? json(net.session(who, `pw-${who}-${net.n + 1}`, undefined, undefined, PEOPLE[who].factors ? 'aal1' : 'aal1'))
          : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
      }
      const t = tokens.get(body.refresh_token);
      if (!t || net.dead.has(t.sid)) return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }, 400);
      if (t.next) {
        let a = body.refresh_token; while (tokens.get(a).next) a = tokens.get(a).next;
        if (Date.now() - t.at < 10000) return json(net.session(t.who, a, now() + 3600, t.sid, tokens.get(a).aal));
        net.dead.add(t.sid);
        return json({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }, 400);
      }
      t.next = `${body.refresh_token}+`; t.at = Date.now();
      return json(net.session(t.who, t.next, now() + 3600, t.sid, t.aal));
    }
    if (/\/auth\/v1\/factors\/[^/]+\/challenge$/.test(p)) return json({ id: 'ch-1', type: 'totp', expires_at: now() + 300 });
    if (/\/auth\/v1\/factors\/[^/]+\/verify$/.test(p)) {                          // the same session, at aal2
      const s = net.session(whoOf(jwt.sub), `mfa-${++net.n}`, now() + 3600, jwt.session_id, 'aal2');
      for (const [, t] of tokens) if (t.sid === jwt.session_id) t.aal = 'aal2';
      return json(s);
    }
    if (/\/auth\/v1\/factors$/.test(p)) return json({ id: 'f-new', type: 'totp', friendly_name: '', totp: { qr_code: '', secret: 'SYNTHETIC', uri: 'otpauth://totp/synthetic' } });
    if (/\/auth\/v1\/user/.test(p)) {
      if (!jwt) return json({ code: 401, msg: 'no session' }, 401);
      if (net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      const who = whoOf(jwt.sub);
      if (q.method() === 'PUT' && JSON.parse(q.postData() || '{}').password) {
        const pw = JSON.parse(q.postData()).password;
        // GoTrue (supabase/auth UserUpdate): a person with a verified MFA factor may change the password only from an aal2 session.
        if (net.aal2Rule && (PEOPLE[who].factors || []).some(f => f.status === 'verified') && jwt.aal !== 'aal2') {
          net.pwRefused.push({ email: PEOPLE[who].email, sid: jwt.session_id, why: 'insufficient_aal', tab });
          return json({ code: 401, error_code: 'insufficient_aal', msg: 'AAL2 session is required to update email or password when MFA is enabled.' }, 401);
        }
        if (net.pw[who] === pw) { net.pwRefused.push({ email: PEOPLE[who].email, why: 'same_password', tab }); return json({ code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' }, 422); }
        net.pw[who] = pw;
        net.pwSets.push({ email: PEOPLE[who].email, sid: jwt.session_id, tab });
        for (const [, t] of tokens) if (PEOPLE[t.who].id === jwt.sub && t.sid !== jwt.session_id) net.dead.add(t.sid);
      }
      return json(PEOPLE[who]);
    }
    if (/\/rpc\/rs_(patch|save)_practice_cas/.test(p) && net.rpc401) return json({ code: 'PGRST301', details: null, hint: null, message: 'JWT expired' }, 401);
    if (/\/rpc\/rs_patch_practice_cas/.test(p)) return json({ code: 'PGRST202', message: 'Could not find the function public.rs_patch_practice_cas in the schema cache' }, 404);
    if (/\/rpc\/rs_save_practice_cas/.test(p)) {
      if (!jwt) return json({ code: '42501', message: 'permission denied for function rs_save_practice_cas' }, 401);
      const role = PEOPLE[whoOf(jwt.sub)].app_metadata.role;
      if (['admin', 'superuser'].includes(role) && jwt.aal !== 'aal2') { net.refused.push({ sid: jwt.session_id, aal: jwt.aal, tab }); return json({ code: '42501', message: 'not authorized' }, 403); }
      const a = JSON.parse(q.postData() || '{}');
      net.saves.push({ sid: jwt.session_id, sub: jwt.sub, data: a.p_data, tab });
      if (+new Date(a.p_expected_saved_at) !== +new Date(net.row.saved_at)) return json({ ok: false, conflict: true, current_saved_at: net.row.saved_at });
      const at = new Date().toISOString(); net.row = { id: 'main', data: a.p_data, saved_at: at };
      return json({ ok: true, saved_at: at });
    }
    if (/\/rest\/v1\/radscheduler$/.test(p) && q.method() === 'GET') return /vnd.pgrst.object/.test(q.headers().accept || '') ? json(net.row) : json([net.row]);
    return json(q.method() === 'GET' ? [] : {});
  });
  net.open = async (p, hash = '', name) => {
    if (name) net.names.set(p, name);
    await p.goto('/index.html?e2e=real' + hash, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  };
  await net.open(page, '', 'rig');
  await page.waitForTimeout(400);
  const at = '2026-12-01T10:00:00.000Z';
  net.row = await page.evaluate(at => {
    S.physicians = [{ id: 1, first: 'T', last: 'Dray', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } },
      { id: 2, first: 'T', last: 'Nash', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } }];
    return { id: 'main', data: JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users: [], savedAt: at, _schemaVersion: _SCHEMA_VERSION })), saved_at: at };
  }, at);
  net.store = (p, who, refresh, exp, aal) => p.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), net.session(who, refresh, exp, undefined, aal));
  net.state = p => p.evaluate(() => { const shown = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    let stored = null; try { stored = JSON.parse(localStorage.getItem('radscheduler-auth') || 'null'); } catch (_) {}
    return { auth: shown('auth'), app: shown('app'), reset: !!document.getElementById('af-reset')?.checkVisibility(), login: !!document.getElementById('af-login')?.checkVisibility(),
      user: CU ? CU.email : null, stored: stored ? stored.user.email : null }; });
  net.tab = async (p = null, who = 'x', name) => {
    p = p || await context.newPage(); await net.open(p, '', name);
    await expect.poll(() => net.state(p), { timeout: 15000 }).toMatchObject({ app: true, user: PEOPLE[who].email });
    await p.waitForTimeout(500);
    return p;
  };
  net.formSignIn = async (p, who, pw = PW) => { await p.fill('#li-email', PEOPLE[who].email); await p.fill('#li-pw', pw); await p.locator('#af-login .abtn').first().click(); };
  net.link = (s, type = '') => `#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer${type ? '&type=' + type : ''}`;
  net.recovery = (who, refresh) => net.link(net.session(who, refresh, undefined, undefined, 'aal1'), 'recovery');   // a reset link: no MFA
  net.visible = p => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  net.setPassword = async (p, pw = 'Synthetic-Only-2!x') => { await p.fill('#rs-pw', pw); await p.fill('#rs-pw2', pw); await p.locator('#af-reset .abtn').click(); };
  net.err = p => p.evaluate(() => { const e = document.getElementById('aerr'); return e && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
  net.mfa = p => p.evaluate(() => ({ ok: _adminMfaOk(), role: document.getElementById('tb-rl').textContent, gate: !!document.getElementById('rs-admin-mfa-gate') }));
  return net;
}

// ── 1. An administrator with MFA who forgot the password ──────────────────────────────────────────────────────────────
// GoTrue refuses a password change from an aal1 session when the person has a verified factor ("AAL2 session is required
// to update email or password when MFA is enabled."). A reset link's session is aal1. rs-v156 keeps the person on the
// new-password form (reload, new tab, back into view) and offers no MFA step there; rs-v155 let the app open on the
// link's session (the bug rs-v156 fixed), where the MFA gate's "Verify now" and Settings > Change password got through.
test('after the password is changed in Settings, the next opening of the app is the app, not "Set a new password"', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await net.store(page, 'y', 'r1');
  const A = await net.tab(page, 'y', 'A');
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.close();                                                                 // not now: they are signed in anyway
  await A.bringToFront();
  expect(await net.state(A)).toMatchObject({ app: true, user: 'y@example.com', stored: 'y@example.com' });
  await A.evaluate(() => { document.getElementById('cp-new-pw').value = 'Synthetic-Only-4!s'; document.getElementById('cp-new-pw2').value = 'Synthetic-Only-4!s'; return changeMyPassword(); });
  await expect.poll(() => net.pwSets.length, { timeout: 8000 }).toBe(1);
  const status = await A.evaluate(() => document.getElementById('cp-pw-status')?.textContent);
  const mark = await A.evaluate(() => localStorage.getItem('rs.recovery'));
  const N = await context.newPage(); await net.open(N, '', 'N'); await N.waitForTimeout(3000);   // the next morning: the app opened anew
  const st = await net.state(N);
  let again = null;
  if (st.reset) {                                                                   // the person types the password just set
    await net.setPassword(N, 'Synthetic-Only-4!s'); await N.waitForTimeout(1500);
    again = { err: await net.err(N), state: await net.state(N) };
  }
  note({ type: 'after Settings > Change password', description: JSON.stringify({ status, mark, newTab: st, again, pwSets: net.pwSets, refused: net.pwRefused }) });
  expect(st).toMatchObject({ app: true, reset: false, user: 'y@example.com' });
});

// ── 3. /reset?full=1 as the real host serves it (vercel.json: Clear-Site-Data: "storage") ──────────────────────────────
// The header empties the origin's storage in the browser before reset.html runs; its localStorage.clear() then finds
// nothing, and clear() on an empty storage fires no storage event (HTML: "if this's map is empty, then return").
// A route that adds the header is not honoured for a fulfilled response here (the page still saw 5 keys), so the
// browser's own deletion is made with the DevTools protocol (Storage.clearDataForOrigin, what the header does).
test('/reset?full=1 with the host\'s Clear-Site-Data header signs out every other open tab', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'y', 'r1');
  const A = await net.tab(page, 'y', 'A');
  const origin = new URL(A.url()).origin;
  const R = await context.newPage(); net.names.set(R, 'R');
  await R.goto('/robots.txt');                                                     // any page of the origin, to hold a protocol session
  const cdp = await context.newCDPSession(R);
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });   // the header's part, done by the browser
  await A.waitForTimeout(2000);
  const afterHeader = { ...(await net.state(A)), keys: await A.evaluate(() => localStorage.length) };
  await R.goto('/reset.html?full=1', { waitUntil: 'domcontentloaded' });           // then the page's own clear(): nothing left to clear
  await expect(R.getByText('Signed out.', { exact: false })).toBeVisible({ timeout: 20000 });
  await A.waitForTimeout(3000);
  const st = await net.state(A);
  note({ type: 'tab A', description: JSON.stringify({ afterHeader, afterPage: st }) });
  expect(st).toMatchObject({ auth: true, app: false, user: null, stored: null });
});

// ── 4. The MFA re-check does not repeat on every return into view ─────────────────────────────────────────────────────
test('an administrator tab asked for MFA again re-checks once, not on each return into view', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page, 'x', 'A');
  const R = await context.newPage();
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await expect.poll(() => net.mfa(A), { timeout: 10000 }).toMatchObject({ ok: false, gate: true });
  const t0 = Date.now();
  for (let i = 0; i < 6; i++) { await net.visible(A); await net.visible(R); await A.waitForTimeout(700); }
  const userReadsA = net.log.filter(l => l.t >= t0 && l.tab === 'A' && /\/auth\/v1\/user$/.test(l.p)).length;
  const all = net.log.filter(l => l.t >= t0).length;
  note({ type: 'requests after the gate, 6 returns into view', description: JSON.stringify({ userReadsA, all, stateR: await net.state(R) }) });
  expect(userReadsA).toBeLessThanOrEqual(1);
  expect(await net.state(R)).toMatchObject({ reset: true, app: false });
});

// ── 5. Stale marks: a normal sign-in after a cancelled / abandoned / expired reset opens the app ─────────────────────
test('a reset left unfinished, then cancelled, then a normal sign-in: the app opens, also after a reload and in a new tab', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.close();                                                                 // abandoned
  const C = await context.newPage(); await net.open(C, '', 'C'); await C.waitForTimeout(2500);
  const owed = await net.state(C);
  await C.getByText('Cancel and sign in normally').click();
  await expect.poll(() => net.state(C), { timeout: 10000 }).toMatchObject({ login: true, reset: false, stored: null });
  await net.formSignIn(C, 'y');
  await expect.poll(() => net.state(C), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
  await C.reload({ waitUntil: 'domcontentloaded' }); await C.waitForTimeout(3000);
  const afterReload = await net.state(C);
  const N = await context.newPage(); await net.open(N, '', 'N'); await N.waitForTimeout(3000);
  note({ type: 'states', description: JSON.stringify({ owed, afterReload, newTab: await net.state(N), mark: await N.evaluate(() => localStorage.getItem('rs.recovery')) }) });
  expect(afterReload).toMatchObject({ app: true, reset: false });
  expect(await net.state(N)).toMatchObject({ app: true, reset: false });
});

test('the reset finished on the phone: the form left open here says the link no longer works and goes; the new password signs in', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  net.dead.add('sid-rec-y'); net.pw.y = 'Synthetic-Phone-5!p';                     // another link, on the phone: GoTrue ends the other sessions
  await net.setPassword(R); await R.waitForTimeout(2000);                          // the person tries here anyway
  const tried = { err: await net.err(R), state: await net.state(R) };
  // rs-v156: "Reset failed: Auth session missing!", and the form came back after a reload.
  expect(tried.err).toContain('no longer works');
  expect(tried.state).toMatchObject({ reset: false });
  await R.reload({ waitUntil: 'domcontentloaded' }); await R.waitForTimeout(3000);
  const reload1 = await net.state(R);
  expect(reload1).toMatchObject({ reset: false, auth: true });
  await net.formSignIn(R, 'y', 'Synthetic-Phone-5!p');
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
});

// ── 7. launchApp: the dropped sign-in's launch runs once ──────────────────────────────────────────────────────────────
test('a tab still loading when its person signs out and a colleague signs in loads the colleague once', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await page.close();
  const A = await context.newPage(); await net.open(A, '', 'A');
  const B = await context.newPage(); await net.open(B, '', 'B');
  net.slow = (p, tab, jwt) => (tab === 'B' && jwt && jwt.sub === PEOPLE.y.id && /\/rest\/v1\/radscheduler$/.test(p) ? 9000 : 0);
  await net.formSignIn(A, 'y');
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject({ user: 'y@example.com' });
  await A.waitForTimeout(500);
  await A.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject({ auth: true, user: null });
  const t0 = Date.now();
  await net.formSignIn(A, 'z');
  await expect.poll(() => net.state(B), { timeout: 25000 }).toMatchObject({ app: true, user: 'z@example.com' });
  await B.waitForTimeout(12000);
  const zReads = net.log.filter(l => l.t >= t0 && l.tab === 'B' && l.sub === PEOPLE.z.id && /\/rest\/v1\/radscheduler$/.test(l.p) && l.m === 'GET').length;
  const zPracs = net.log.filter(l => l.t >= t0 && l.tab === 'B' && l.sub === PEOPLE.z.id && /\/rest\/v1\/practices$/.test(l.p)).length;
  note({ type: 'tab B row / practices reads for the colleague', description: `${zReads} / ${zPracs}` });
  expect({ zReads, zPracs }).toEqual({ zReads: 1, zPracs: 1 });
});

// ── 8. The new message for #error_code links ──────────────────────────────────────────────────────────────────────────
test('an SSO sign-in that comes back with an error is not told its "email link" expired', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, '#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance', 'R');
  await R.waitForTimeout(2500);
  const err = await net.err(R);
  note({ type: 'message', description: err });
  expect(err).not.toMatch(/email link has expired|Forgot password/i);
});

// ── 9. A used / expired reset link clicked while the person works in another tab ─────────────────────────────────────
test('a used reset link clicked again while the person works in another tab signs nobody out and loses no edit', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');                                                // an administrator at aal2 (the rig's saver)
  const A = await net.tab(page, 'x', 'A');
  await A.evaluate(() => { S.physicians[0].last = 'Edited-in-A'; triggerSave(); });
  const R = await context.newPage();
  await net.open(R, '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', 'R');
  await R.waitForTimeout(3000);
  await expect.poll(() => (net.saves.some(s => /Edited-in-A/.test(s.data)) ? 'saved' : 'not saved'), { timeout: 10000 }).toBe('saved');
  note({ type: 'states', description: JSON.stringify({ A: await net.state(A), R: await net.state(R), err: await net.err(R), logouts: net.logouts }) });
  expect(await net.state(A)).toMatchObject({ app: true, user: 'x@example.com', stored: 'x@example.com' });
  expect(net.logouts).toEqual([]);
});

// ── 10. The pre-login preload reads nothing now: what relied on USERS being there ────────────────────────────────────
// _hydrateUserFromSession picks CU from USERS by email (its id, physId); the preload filled USERS only in a browser that
// held the leftover 'sb-<ref>-auth-token'. A person whose physician link is only in the practice's users list
// (app_metadata without physId) and whose users-list id is not the account id.
test('a person linked to a physician only in the users list signs in on a browser without the preload', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const row = JSON.parse(net.row.data);
  row.users = [{ id: 'pu-y', email: 'y@example.com', role: 'user', first: 'Yo', last: 'Two', physId: 2 }];
  net.row = { ...net.row, data: JSON.stringify(row) };
  const A = await context.newPage(); await net.open(A, '', 'A');
  await net.formSignIn(A, 'y');
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
  await A.waitForTimeout(2500);
  const cu = await A.evaluate(() => ({ id: CU.id, physId: CU.physId, users: USERS.map(u => u.id + ':' + u.email + ':' + u.physId) }));
  note({ type: 'CU after sign-in (no preload)', description: JSON.stringify(cu) });
});
