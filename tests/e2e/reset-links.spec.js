// Sign-in and reset links (#access_token in the URL) reach the app's client (fixed in rs-v155).
// Real vendored supabase-js; every request to a non-local host is answered by the fake auth / REST server below
// (the rig of cross-tab-signout.spec.js, extended with /recover, PUT /user, /sso, aal per session, the MFA challenge and
// verify, GoTrue's aal2 rule for a password change, and the save RPC's admin + aal2 check of
// 20261205000000_rs_patch_practice_cas.sql). Synthetic people and data only.
// From the independent check of rs-v155 (rs-v156 fixes). On rs-v154 the reset form never appeared, so the form tests
// fail there at their first step. Not here, left on purpose: the token address in the tab history (the implicit flow).
// From the independent check of rs-v157 (rs-v158 fixes): an #error_code link's own words only after an SSO sign-in this tab
// started; an administrator with two authenticator apps (verify takes a code per factor: net.codes, default 123456).
const { test, expect } = require('@playwright/test');

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const unb64 = s => { try { return JSON.parse(Buffer.from(s, 'base64url').toString()); } catch (_) { return null; } };
const now = () => Math.floor(Date.now() / 1000);
const note = a => { test.info().annotations.push(a); console.log(`[note] ${test.info().title.slice(0, 12)} ${a.type}: ${a.description}`); };
const REF = 'tpbgwvisikbuqhmlqtky';                                                 // the baked project ref (never contacted)
const PEOPLE = {
  x: { id: 'u1', aud: 'authenticated', email: 'x@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Xa', last: 'One' },
       factors: [{ id: 'f-x', factor_type: 'totp', status: 'verified' }] },          // an administrator with MFA, as the app requires
  y: { id: 'u2', aud: 'authenticated', email: 'y@example.com', app_metadata: { role: 'user', practiceId: 'main' }, user_metadata: { first: 'Yo', last: 'Two' } },
  z: { id: 'u4', aud: 'authenticated', email: 'z@example.com', app_metadata: { role: 'user', practiceId: 'main' }, user_metadata: { first: 'Zed', last: 'Four' } },
  n: { id: 'u3', aud: 'authenticated', email: 'new@hospital.example', app_metadata: { provider: 'sso:p1', providers: ['sso:p1'] }, user_metadata: { first: 'New', last: 'Sso', physId: 1 } },
  w: { id: 'u5', aud: 'authenticated', email: 'w@example.com', app_metadata: { role: 'admin', practiceId: 'main' }, user_metadata: { first: 'Wy', last: 'Five' },
       factors: [{ id: 'f-old', factor_type: 'totp', status: 'verified', friendly_name: 'old phone' },   // an administrator who moved to a new
                 { id: 'f-ph', factor_type: 'phone', status: 'verified', phone: '15550100000' },        // phone: Settings > Admin MFA always offers
                 { id: 'f-new', factor_type: 'totp', status: 'verified', friendly_name: 'new phone' },   // "Enroll authenticator"; none is removed
                 { id: 'f-u', factor_type: 'totp', status: 'unverified' }] },
};

async function rig(context, page) {
  const net = { off: false, slow: () => 0, userDelay: 0, log: [], logouts: [], saves: [], refused: [], recovers: [], pwSets: [], pwRefused: [], mfa: [], mfaBy: [], codes: {}, dead: new Set(), n: 0, row: null };
  const tokens = new Map();                                                        // refresh token -> { who, sid, aal, next, at }
  net.session = (who, refresh, { exp = now() + 3600, sid = 'sid-' + refresh, aal = 'aal2', method = 'password' } = {}) => {
    if (!tokens.has(refresh)) tokens.set(refresh, { who, sid, aal, method, next: null, at: 0 });
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PEOPLE[who].id, exp, aal, amr: [{ method, timestamp: now() }], session_id: sid, role: 'authenticated', n: ++net.n })}.sig`,
      refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: PEOPLE[who] };
  };
  const bearer = q => { const a = (q.headers().authorization || '').split(' ')[1] || ''; const p = unb64(a.split('.')[1] || ''); return p && p.session_id ? p : null; };
  const whoOf = sub => Object.keys(PEOPLE).find(k => PEOPLE[k].id === sub);
  await context.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await context.routeWebSocket(/.*/, () => {});                                   // opens, and never answers
  await context.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()), jwt = bearer(q), p = u.pathname;
    net.log.push({ p, m: q.method(), sid: jwt && jwt.session_id, t: Date.now() });
    if (net.off || !/supabase\.co$/.test(u.hostname)) return r.abort('internetdisconnected');
    const ms = net.slow(p); if (ms) await new Promise(x => setTimeout(x, ms));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
    if (/\/auth\/v1\/logout/.test(p)) {                                            // global (the client's default): every session of that person
      const scope = u.searchParams.get('scope') || 'global';
      net.logouts.push({ sid: jwt && jwt.session_id, sub: jwt && jwt.sub, scope });
      if (jwt) for (const [, t] of tokens) if (scope === 'local' ? t.sid === jwt.session_id : PEOPLE[t.who].id === jwt.sub) net.dead.add(t.sid);
      return r.fulfill({ status: 204, headers: cors }).catch(() => {});
    }
    if (/\/auth\/v1\/recover/.test(p)) { net.recovers.push({ email: JSON.parse(q.postData() || '{}').email, redirect: u.searchParams.get('redirect_to') }); return json({}); }
    if (/\/auth\/v1\/sso/.test(p)) return json({ url: net.ssoUrl });
    if (/\/auth\/v1\/token/.test(p)) {
      const body = JSON.parse(q.postData() || '{}');
      if (u.searchParams.get('grant_type') === 'password') {
        const who = Object.keys(PEOPLE).find(k => PEOPLE[k].email === body.email);
        return who ? json(net.session(who, `pw-${who}-${net.n + 1}`)) : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
      }
      const t = tokens.get(body.refresh_token);
      if (!t || net.dead.has(t.sid)) return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }, 400);
      if (t.next) {
        let a = body.refresh_token; while (tokens.get(a).next) a = tokens.get(a).next;
        if (Date.now() - t.at < 10000) return json(net.session(t.who, a, { sid: t.sid, aal: t.aal, method: t.method }));
        net.dead.add(t.sid);
        return json({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }, 400);
      }
      t.next = `${body.refresh_token}+`; t.at = Date.now();
      return json(net.session(t.who, t.next, { sid: t.sid, aal: t.aal, method: t.method }));
    }
    if (/\/auth\/v1\/factors\/[^/]+\/challenge$/.test(p)) { net.mfa.push('challenge'); net.mfaBy.push(`challenge ${p.split('/')[4]}`); return json({ id: `ch-${++net.n}`, type: 'totp', expires_at: now() + 300 }); }
    if (/\/auth\/v1\/factors\/[^/]+\/verify$/.test(p)) {                          // the same session, raised to aal2 (code 123456)
      const code = JSON.parse(q.postData() || '{}').code, fid = p.split('/')[4];
      net.mfa.push(`verify ${code}`); net.mfaBy.push(`verify ${fid} ${code}`);
      if (code !== (net.codes[fid] || '123456')) return json({ code: 422, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }, 422);
      for (const [, t] of tokens) if (t.sid === jwt.session_id) t.aal = 'aal2';
      return json(net.session(whoOf(jwt.sub), `mfa-${++net.n}`, { sid: jwt.session_id, aal: 'aal2', method: 'totp' }));
    }
    if (/\/auth\/v1\/user/.test(p)) {
      if (!jwt) return json({ code: 401, msg: 'no session' }, 401);
      if (net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      if (q.method() === 'PUT') {                                                  // updateUser({ password }): GoTrue ends the person's other sessions
        const body = JSON.parse(q.postData() || '{}');
        // GoTrue (UserUpdate): a person with a verified MFA factor changes the password only from an aal2 session. Emulated
        // here from the supabase/auth source, not checked against the real server.
        if (body.password && (PEOPLE[whoOf(jwt.sub)].factors || []).some(f => f.status === 'verified') && jwt.aal !== 'aal2') {
          net.pwRefused.push({ email: PEOPLE[whoOf(jwt.sub)].email, sid: jwt.session_id });
          return json({ code: 401, error_code: 'insufficient_aal', msg: 'AAL2 session is required to update email or password when MFA is enabled.' }, 401);
        }
        if (body.password) {
          net.pwSets.push({ email: PEOPLE[whoOf(jwt.sub)].email, sid: jwt.session_id });
          for (const [, t] of tokens) if (PEOPLE[t.who].id === jwt.sub && t.sid !== jwt.session_id) net.dead.add(t.sid);
        }
        return json(PEOPLE[whoOf(jwt.sub)]);
      }
      if (net.userDelay) await new Promise(x => setTimeout(x, net.userDelay));
      return json(PEOPLE[whoOf(jwt.sub)]);
    }
    if (/\/rpc\/rs_patch_practice_cas/.test(p)) return json({ code: 'PGRST202', message: 'Could not find the function public.rs_patch_practice_cas in the schema cache' }, 404);
    if (/\/rpc\/rs_save_practice_cas/.test(p)) {
      if (!jwt) return json({ code: '42501', message: 'permission denied for function rs_save_practice_cas' }, 401);
      const who = whoOf(jwt.sub), role = PEOPLE[who].app_metadata.role;
      // radscheduler_admin_aal2() / radscheduler_admin_same_practice(): admin or superuser AND aal = 'aal2'
      if (!['admin', 'superuser'].includes(role) || jwt.aal !== 'aal2') { net.refused.push({ sid: jwt.session_id, aal: jwt.aal }); return json({ code: '42501', message: 'not authorized' }, 403); }
      const a = JSON.parse(q.postData() || '{}');
      net.saves.push({ sid: jwt.session_id, data: a.p_data });
      if (+new Date(a.p_expected_saved_at) !== +new Date(net.row.saved_at)) return json({ ok: false, conflict: true, current_saved_at: net.row.saved_at });
      const at = new Date().toISOString(); net.row = { id: 'main', data: a.p_data, saved_at: at };
      return json({ ok: true, saved_at: at });
    }
    if (/\/rest\/v1\/radscheduler$/.test(p) && q.method() === 'GET') {
      const one = /vnd.pgrst.object/.test(q.headers().accept || '');
      if (!jwt) return json({ code: '42501', message: 'permission denied for table radscheduler' }, 401);
      if (u.searchParams.get('id') !== 'eq.main' || PEOPLE[whoOf(jwt.sub)].app_metadata.practiceId !== 'main')   // RLS: own practice only
        return one ? json({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'JSON object requested, multiple (or no) rows returned' }, 406) : json([]);
      return one ? json(net.row) : json([net.row]);
    }
    return json(q.method() === 'GET' ? [] : {});
  });
  net.open = async (p, hash = '') => {
    await p.goto('/index.html?e2e=real' + hash, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  };
  await net.open(page);
  await page.waitForTimeout(400);
  net.origin = new URL(page.url()).origin;
  const at = '2026-12-01T10:00:00.000Z';
  net.row = await page.evaluate(at => {
    S.physicians = [{ id: 1, first: 'T', last: 'Dray', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } },
      { id: 2, first: 'T', last: 'Nash', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } }];
    const users = [{ id: 'pu1', email: 'colleague@example.com', role: 'user', first: 'Pat', last: 'Roster', physId: 2 }];
    return { id: 'main', data: JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users, savedAt: at, _schemaVersion: _SCHEMA_VERSION })), saved_at: at };
  }, at);
  net.store = (p, who, refresh, o) => p.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), net.session(who, refresh, o));
  net.state = p => p.evaluate(() => { const shown = id => { const e = document.getElementById(id); return !!e && e.checkVisibility(); };
    let stored = null; try { stored = JSON.parse(localStorage.getItem('radscheduler-auth') || 'null'); } catch (_) {}
    return { auth: shown('auth'), app: shown('app'), reset: shown('af-reset'), login: shown('af-login'), user: CU ? CU.email : null, stored: stored ? stored.user.email : null }; });
  net.tab = async (p = null, who = 'x') => {                                       // a tab opened from the stored sign-in
    p = p || await context.newPage(); await net.open(p);
    await expect.poll(() => net.state(p), { timeout: 15000 }).toMatchObject({ app: true, user: PEOPLE[who].email });
    await p.waitForTimeout(500);
    return p;
  };
  net.edited = () => (net.saves.find(s => /Edited-in-A/.test(s.data)) ? 'saved' : 'not saved');
  net.link = (s, type = '') => `#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer${type ? '&type=' + type : ''}`;
  net.recovery = (who, refresh) => net.link(net.session(who, refresh, { aal: 'aal1', method: 'otp' }), 'recovery');
  net.visible = p => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));   // the tab comes back into view
  net.setPassword = async (p, pw = 'Synthetic-Only-2!x') => { await p.fill('#rs-pw', pw); await p.fill('#rs-pw2', pw); await p.locator('#af-reset .abtn').click(); };
  net.err = p => p.evaluate(() => { const e = document.getElementById('aerr'); return e && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
  return net;
}

test('the new-password form stays when the reset tab comes back into view', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });                // rs-v154: never shown (the link was lost)
  await R.waitForTimeout(500);
  await net.visible(R);                                                              // the client says SIGNED_IN again (_recoverAndRefresh)
  await R.waitForTimeout(2500);
  // rs-v155: the SIGNED_IN-while-signed-out handler opens the app on the recovery session; the form is gone and no
  // password was ever set (the person's old, forgotten password is still the only one).
  expect(await net.state(R)).toMatchObject({ reset: true, app: false, user: null });
  expect(net.pwSets).toEqual([]);
});

test('the whole journey: Forgot password? in one tab, the link in another; going back to the first leaves the form in place', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const C = page;                                                                    // the sign-in page the person asked from
  await C.fill('#li-email', 'y@example.com');
  C.once('dialog', d => d.accept());
  await C.getByText('Forgot password?').click();
  await expect.poll(() => net.recovers.length).toBe(1);
  expect(net.recovers[0]).toMatchObject({ email: 'y@example.com', redirect: `${net.origin}/index.html` });
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.waitForTimeout(500);
  const cBefore = await net.state(C);                                                // rs-v155: tab C shows the reset form too (PASSWORD_RECOVERY, !CU)
  await net.visible(C);                                                              // the person looks at tab C again
  await R.waitForTimeout(2500);
  note({ type: 'tab C', description: JSON.stringify({ before: cBefore, after: await net.state(C) }) });
  expect(await net.state(R)).toMatchObject({ reset: true, app: false, user: null });
});

test('reloading the reset tab before saving shows the form again, not the app', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  expect(await R.evaluate(() => location.href)).toMatch(/index\.html\?e2e=real#?$/); // the token left the address bar
  await R.reload({ waitUntil: 'domcontentloaded' }); await R.waitForTimeout(2500);
  expect(await net.state(R)).toMatchObject({ reset: true, app: false });
});

test('after a reset, Sign Out shows the sign-in form, not "Set a new password" with the last person\'s email', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
  expect(net.pwSets).toEqual([{ email: 'y@example.com', sid: 'sid-rec-y' }]);
  await R.waitForTimeout(1000);
  await R.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ auth: true, app: false, user: null });
  note({ type: 'sign-in page', description: JSON.stringify({ state: await net.state(R), hint: await R.evaluate(() => document.getElementById('reset-email-hint')?.textContent) }) });
  expect(await net.state(R)).toMatchObject({ login: true, reset: false });
});

test('an expired or used link says so on the sign-in page and leaves the address clean', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await R.waitForTimeout(2500);
  const st = { ...(await net.state(R)), err: await R.evaluate(() => { const e = document.getElementById('aerr'); return e && getComputedStyle(e).display !== 'none' ? e.textContent : ''; }), url: await R.evaluate(() => location.hash) };
  note({ type: 'expired link', description: JSON.stringify(st) });
  expect(st).toMatchObject({ auth: true, app: false });
  expect(st.err).toMatch(/expired|invalid|new link|again/i);
  expect(st.url).toBe('');                                                            // rs-v155: the error stayed in the address
});

test('a leftover sb-<ref>-auth-token (a link opened under rs-v154) is removed and never used', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const left = net.session('z', 'left1', { exp: now() - 60, aal: 'aal1', method: 'otp' });   // expired: the preload client refreshes it
  await page.evaluate(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${REF}-auth-token`, left]);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page);                                                     // x signs in (stored), works, signs out
  await A.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => net.state(A), { timeout: 15000 }).toMatchObject({ auth: true, user: null, stored: null });
  const mark = net.log.length;
  await A.reload({ waitUntil: 'domcontentloaded' }); await A.waitForTimeout(3000);   // the sign-in page, next morning
  const before = net.log.slice(0, mark).filter(l => l.sid === 'sid-left1').map(l => `${l.m} ${l.p}`);
  const after = net.log.slice(mark).filter(l => l.sid === 'sid-left1').map(l => `${l.m} ${l.p}`);
  note({ type: 'leftover before sign-out', description: JSON.stringify({ before, refreshes: net.log.filter(l => /\/token/.test(l.p)).length }) });
  const seen = await A.evaluate(k => ({ key: !!localStorage.getItem(k), users: USERS.map(u => u.email) }), `sb-${REF}-auth-token`);
  note({ type: 'leftover', description: JSON.stringify({ after, seen, state: await net.state(A) }) });
  expect.soft(after, 'requests made with the leftover session after the sign-out').toEqual([]);
  expect(seen.key).toBe(false);
});

// An administrator (MFA required) who forgot the password: GoTrue sets it only from an aal2 session, and a reset link's is
// aal1. rs-v156 kept the person on the form (reload, new tab, back into view) with "Reset failed: AAL2 session is
// required..." and no MFA step: no way to set a password. (rs-v155 opened the app on the link's session by mistake,
// where the MFA gate and Settings > Change password got through.) The form now asks for the authenticator code first.
test('an administrator with MFA who forgot the password sets a new one from a reset link: the authenticator code first', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('x', 'rec-x'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await expect(R.locator('#rs-code-row')).toBeVisible();                             // rs-v158: on the form, not a prompt()
  await expect(R.locator('#rs-code-row label')).toHaveText(/authenticator/i);
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await R.fill('#rs-code', '123456');
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com', reset: false });
  expect(dialogs).toBe(0);
  expect(net.mfa).toEqual(['challenge', 'verify 123456']);
  expect(net.pwRefused).toEqual([]);
  expect(net.pwSets).toEqual([{ email: 'x@example.com', sid: 'sid-rec-x' }]);           // the link's session, raised to aal2
  await R.waitForTimeout(1500);
  expect(await R.evaluate(() => ({ ok: _adminMfaOk(), lvl: _MFA_STATUS.currentLevel, gate: !!document.getElementById('rs-admin-mfa-gate'), mark: localStorage.getItem('rs.recovery') })))
    .toEqual({ ok: true, lvl: 'aal2', gate: false, mark: null });
  await R.evaluate(() => { S.physicians[0].last = 'Edited-in-A'; triggerSave(); });
  await expect.poll(net.edited, { timeout: 10000 }).toBe('saved');
  expect(net.refused).toEqual([]);
});

test('the authenticator code not given or refused: nothing is set, the form stays and says why; then the right code saves', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('x', 'rec-x'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await net.setPassword(R);                                                          // no code typed
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/Enter the 6-digit code from your authenticator app/);
  expect(await net.state(R)).toMatchObject({ reset: true, app: false, user: null });
  expect(net.mfa).toEqual([]);                                                        // nothing asked of the server yet
  await R.fill('#rs-code', '000000');                                                 // a wrong code
  await R.locator('#af-reset .abtn').click();
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/That code did not work \(Invalid TOTP code entered\)/);
  expect(await R.inputValue('#rs-code')).toBe('');                                    // emptied for the next one
  expect(await net.err(R)).not.toMatch(/link has expired/);                          // not the "invalid" of an expired link
  await expect(R.locator('#af-reset .abtn')).toHaveText('Save new password');
  expect({ sets: net.pwSets, refused: net.pwRefused }).toEqual({ sets: [], refused: [] });   // no password request at all
  await R.reload({ waitUntil: 'domcontentloaded' }); await R.waitForTimeout(2500);  // still owed: the form, not the app
  expect(await net.state(R)).toMatchObject({ reset: true, app: false });
  await expect(R.locator('#rs-code-row')).toBeVisible();
  await R.fill('#rs-code', '123456');
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
  expect(net.pwSets).toEqual([{ email: 'x@example.com', sid: 'sid-rec-x' }]);
  expect(net.mfa).toEqual(['challenge', 'verify 000000', 'challenge', 'verify 123456']);
});

test('a person without MFA: the reset asks no code and makes no MFA request', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('y', 'rec-y'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.waitForTimeout(500);
  expect(await R.locator('#rs-code-row').isVisible()).toBe(false);                  // no code field
  const mark = net.log.length;
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
  expect(net.pwSets).toEqual([{ email: 'y@example.com', sid: 'sid-rec-y' }]);
  expect({ dialogs, mfa: net.mfa, factorReads: net.log.slice(mark).filter(l => /\/factors/.test(l.p)).length }).toEqual({ dialogs: 0, mfa: [], factorReads: 0 });
});

test('OK: an SSO sign-in (doSSOLogin) for a person with no practice or role opens an empty "not registered" app and writes nothing', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  net.ssoUrl = `${net.origin}/index.html${net.link(net.session('n', 'sso1', { aal: 'aal1', method: 'sso/saml' }))}`;
  page.once('dialog', d => d.accept('hospital.example'));
  await Promise.all([page.waitForURL(/access_token/, { waitUntil: 'commit' }), page.getByRole('link', { name: 'Continue with SSO' }).click()]);
  await page.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  await expect.poll(() => net.state(page), { timeout: 15000 }).toMatchObject({ app: true, user: 'new@hospital.example' });
  await page.waitForTimeout(2000);
  const st = await page.evaluate(() => ({ role: CU.role, row: _ROW_ID, physId: CU.physId, physicians: S.physicians.length, admin: _isAdminOrSU() }));
  note({ type: 'sso user', description: JSON.stringify(st) });
  expect(st).toMatchObject({ role: 'user', row: '__unassigned__', admin: false });
  expect(net.saves.length + net.refused.length).toBe(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /auth-token|radscheduler-auth/.test(k)))).toEqual(['radscheduler-auth']);
});

test('a second reset link opened in the same browser: the open form names the person whose password it now sets', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await expect(R.locator('#reset-email-hint')).toHaveText('y@example.com');
  const R2 = await context.newPage();
  await net.open(R2, net.recovery('z', 'rec-z'));                                     // a colleague at the same workstation
  await expect(R2.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.bringToFront();
  // The browser holds one session (z's). rs-v155: tab R kept naming y and set z's password.
  await expect(R.locator('#reset-email-hint')).toHaveText('z@example.com', { timeout: 8000 });
  await R.evaluate(() => { document.getElementById('reset-email-hint').textContent = 'y@example.com'; });   // as if it had not caught up
  await R.fill('#rs-pw', 'Synthetic-Only-3!y'); await R.fill('#rs-pw2', 'Synthetic-Only-3!y');
  await R.evaluate(() => _submitNewPassword());
  await expect(R.locator('#reset-email-hint')).toHaveText('z@example.com');
  await expect(R.locator('#aerr')).toContainText('Another reset link was opened');
  expect(net.pwSets).toEqual([]);                                                      // nothing set under the wrong name
});

// ── rs-v158: an #error_code link's own words only after an SSO sign-in this tab started ──────────────────────────────
// Anyone can mail a link to the app's real address with any error_description. rs-v157 showed it word for word in the
// red box above the sign-in fields ("Sign-in did not complete: ... call the help desk at ... or go to ...").
test('a crafted #error_code link shows a fixed sentence, not the words in the link, and leaves the address clean', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const words = 'Your account was locked after suspicious activity. To unlock it call the help desk at 555-0100 or go to radsched-help.example';
  const R = await context.newPage();
  await net.open(R, '#error=server_error&error_code=unexpected_failure&error_description=' + encodeURIComponent(words));
  await R.waitForTimeout(2000);
  expect(await net.err(R)).toBe('Sign-in did not complete (unexpected_failure). Try again; if it keeps happening, tell your administrator.');
  expect({ hash: await R.evaluate(() => location.hash), login: (await net.state(R)).login }).toEqual({ hash: '', login: true });
  // A code that is not one (digits, dots, markup) is not named either; nothing of the link becomes an element.
  const R2 = await context.newPage();                                                // (in R, only the address's # part would change: no new load)
  await R2.addInitScript(() => { window.__pwned = 0; });
  await net.open(R2, '#error_code=' + encodeURIComponent('call_555-0100.example<img src=x onerror="window.__pwned=1">') + '&error_description=' + encodeURIComponent(words));
  await R2.waitForTimeout(2000);
  expect(await net.err(R2)).toBe('Sign-in did not complete. Try again; if it keeps happening, tell your administrator.');
  expect(await R2.evaluate(() => ({ els: document.getElementById('aerr').children.length, pwned: window.__pwned }))).toEqual({ els: 0, pwned: 0 });
});

test('an SSO sign-in started in this tab that comes back with an error shows the server\'s words, once; they stay inside the box', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const desc = 'No email address was found in the SAML assertion from https://idp.hospital.example/' + 'saml2'.repeat(30);
  net.ssoUrl = `${net.origin}/index.html#error=server_error&error_code=saml_assertion_no_email&error_description=${encodeURIComponent(desc)}`;
  page.once('dialog', d => d.accept('hospital.example'));
  await Promise.all([page.waitForURL(/error_code/, { waitUntil: 'commit' }), page.getByRole('link', { name: 'Continue with SSO' }).click()]);
  await page.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  await expect.poll(() => net.err(page), { timeout: 8000 }).toBe('Sign-in did not complete: ' + desc.slice(0, 200));
  expect(await page.evaluate(() => { const e = document.getElementById('aerr'); return { hash: location.hash, spills: e.scrollWidth > e.clientWidth, flag: sessionStorage.getItem('rs.ssoStarted') }; }))
    .toEqual({ hash: '', spills: false, flag: null });
  // The next load of this tab is not an SSO return: a crafted link opened here now gets the fixed sentence.
  await net.open(page, '#error_code=unexpected_failure&error_description=' + encodeURIComponent('Call the help desk at 555-0100'));
  await page.waitForTimeout(2000);
  expect(await net.err(page)).toBe('Sign-in did not complete (unexpected_failure). Try again; if it keeps happening, tell your administrator.');
});

// ── rs-v158: an administrator with two authenticator apps ─────────────────────────────────────────────────────────────
// The app always offers "Enroll authenticator" and removes no factor: after a new phone, the old one's factor is listed
// first. rs-v157 challenged only the first verified factor, so with the old phone gone the reset could never be finished.
test('two authenticator apps, only the new phone at hand: one code asked, tried against each app, and the password is set', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  net.codes = { 'f-old': '111111', 'f-new': '222222', 'f-ph': '333333' };
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('w', 'rec-w'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.fill('#rs-code', '222222');
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'w@example.com', reset: false });
  expect({ dialogs, mfaBy: net.mfaBy, pwSets: net.pwSets, pwRefused: net.pwRefused }).toEqual({
    dialogs: 0, pwRefused: [], pwSets: [{ email: 'w@example.com', sid: 'sid-rec-w' }],
    mfaBy: ['challenge f-old', 'verify f-old 222222', 'challenge f-new', 'verify f-new 222222'] });   // the phone (SMS) factor is not challenged: no text
});

test('two authenticator apps, a wrong code: tried against both, nothing set, the form says why; the old phone\'s code then saves at once', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  net.codes = { 'f-old': '111111', 'f-new': '222222', 'f-ph': '333333' };
  const R = await context.newPage();
  await net.open(R, net.recovery('w', 'rec-w'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.fill('#rs-code', '999999');
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/^That code did not work \(Invalid TOTP code entered\)\. The new password was not saved/);
  expect({ mfaBy: net.mfaBy, sets: net.pwSets, refused: net.pwRefused, st: await net.state(R) }).toMatchObject({
    mfaBy: ['challenge f-old', 'verify f-old 999999', 'challenge f-new', 'verify f-new 999999'], sets: [], refused: [], st: { reset: true, app: false } });
  await expect(R.locator('#af-reset .abtn')).toHaveText('Save new password');
  await R.fill('#rs-code', '111111');
  await R.locator('#af-reset .abtn').click();
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'w@example.com' });
  expect(net.mfaBy.slice(4)).toEqual(['challenge f-old', 'verify f-old 111111']);
  expect(net.pwSets).toEqual([{ email: 'w@example.com', sid: 'sid-rec-w' }]);
});
