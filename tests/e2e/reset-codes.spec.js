// From the independent check of rs-v157 (3a58e74), fixed in rs-v158: the authenticator code at a password reset (typed on
// the form, #rs-code), a reset link that has ended, and the #error_code message. Real vendored supabase-js; every request
// to a non-local host is answered by the fake auth / REST server below (the rig() of reset-links.spec.js, extended:
// people per test, a code per factor, hooks on challenge / verify / GET and PUT /user, requests tagged by tab, per-tab
// delays). Synthetic people and data only. No real sign-in, no real credentials, nothing leaves the machine.
const { test, expect } = require('@playwright/test');

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const unb64 = s => { try { return JSON.parse(Buffer.from(s, 'base64url').toString()); } catch (_) { return null; } };
const now = () => Math.floor(Date.now() / 1000);
const note = a => { test.info().annotations.push(a); console.log(`[note] ${test.info().title.slice(0, 14)} ${a.type}: ${a.description}`); };
const basePeople = () => ({
  x: { id: 'u1', aud: 'authenticated', email: 'x@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Xa', last: 'One' },
       factors: [{ id: 'f-x', factor_type: 'totp', status: 'verified' }] },
  y: { id: 'u2', aud: 'authenticated', email: 'y@example.com', app_metadata: { role: 'user', practiceId: 'main' }, user_metadata: { first: 'Yo', last: 'Two' } },
  z: { id: 'u4', aud: 'authenticated', email: 'z@example.com', app_metadata: { role: 'user', practiceId: 'main' }, user_metadata: { first: 'Zed', last: 'Four' } },
});
const clone = o => JSON.parse(JSON.stringify(o));

async function rig(context, page, PEOPLE = basePeople()) {
  const net = { off: false, slow: () => 0, log: [], logouts: [], saves: [], refused: [], pwSets: [], pwRefused: [], mfa: [], dead: new Set(), n: 0, row: null,
    names: new Map(), codes: { 'f-x': '123456' }, challenges: new Map(), hook: {}, PEOPLE };
  const tokens = new Map();                                                        // refresh token -> { who, sid, aal, next, at }
  net.tokens = tokens;
  net.session = (who, refresh, { exp = now() + 3600, sid = 'sid-' + refresh, aal = 'aal2', method = 'password' } = {}) => {
    if (!tokens.has(refresh)) tokens.set(refresh, { who, sid, aal, method, next: null, at: 0 });
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PEOPLE[who].id, exp, aal, amr: [{ method, timestamp: now() }], session_id: sid, role: 'authenticated', n: ++net.n })}.sig`,
      refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: clone(PEOPLE[who]) };
  };
  const bearer = q => { const a = (q.headers().authorization || '').split(' ')[1] || ''; const p = unb64(a.split('.')[1] || ''); return p && p.session_id ? p : null; };
  const whoOf = sub => Object.keys(PEOPLE).find(k => PEOPLE[k].id === sub);
  const tabOf = q => { try { return net.names.get(q.frame().page()) || '?'; } catch (_) { return '?'; } };
  await context.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await context.routeWebSocket(/.*/, () => {});                                   // opens, and never answers
  await context.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()), jwt = bearer(q), p = u.pathname, tab = tabOf(q);
    net.log.push({ p, m: q.method(), sid: jwt && jwt.session_id, aal: jwt && jwt.aal, tab, t: Date.now() });
    if (net.off || !/supabase\.co$/.test(u.hostname)) return r.abort('internetdisconnected');
    const ms = net.slow(p, tab, jwt, q.method()); if (ms) await new Promise(x => setTimeout(x, ms));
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
      for (const [, o] of tokens) if (o.sid === t.sid) o.aal = t.aal;
      return json(net.session(t.who, t.next, { sid: t.sid, aal: t.aal, method: t.method }));
    }
    let m;
    if ((m = p.match(/\/auth\/v1\/factors\/([^/]+)\/challenge$/))) {
      const fid = m[1];
      net.mfa.push(`challenge ${fid}`);
      if (jwt && net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      if (net.hook.challenge) { const h = net.hook.challenge(fid); if (h) return json(h.body, h.status); }
      const f = (PEOPLE[whoOf(jwt.sub)].factors || []).find(f => f.id === fid);
      if (!f) return json({ code: 404, error_code: 'mfa_factor_not_found', msg: 'Factor not found' }, 404);
      const id = `ch-${++net.n}`; net.challenges.set(id, { fid, at: Date.now() });
      return json({ id, type: f.factor_type, expires_at: now() + 300 });
    }
    if ((m = p.match(/\/auth\/v1\/factors\/([^/]+)\/verify$/))) {                  // the same session, raised to aal2
      const fid = m[1], body = JSON.parse(q.postData() || '{}');
      net.mfa.push(`verify ${fid} ${body.code}`);
      if (jwt && net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      if (net.hook.verify) { const h = net.hook.verify(fid, body); if (h) return json(h.body, h.status); }
      const ch = net.challenges.get(body.challenge_id);
      if (!ch || ch.fid !== fid) return json({ code: 404, error_code: 'mfa_challenge_not_found', msg: 'MFA challenge not found' }, 404);
      if (body.code !== net.codes[fid]) return json({ code: 422, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }, 422);
      for (const [, t] of tokens) if (t.sid === jwt.session_id) t.aal = 'aal2';
      return json(net.session(whoOf(jwt.sub), `mfa-${++net.n}`, { sid: jwt.session_id, aal: 'aal2', method: 'totp' }));
    }
    if (/\/auth\/v1\/user/.test(p)) {
      if (!jwt) return json({ code: 401, msg: 'no session' }, 401);
      if (net.hook.user) { const h = net.hook.user(q.method(), tab); if (h) return json(h.body, h.status); }
      if (net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      const who = whoOf(jwt.sub);
      if (q.method() === 'PUT') {
        const body = JSON.parse(q.postData() || '{}');
        // GoTrue (UserUpdate): a person with a verified MFA factor changes the password only from an aal2 session.
        if (body.password && (PEOPLE[who].factors || []).some(f => f.status === 'verified') && jwt.aal !== 'aal2') {
          net.pwRefused.push({ email: PEOPLE[who].email, sid: jwt.session_id, tab });
          return json({ code: 401, error_code: 'insufficient_aal', msg: 'AAL2 session is required to update email or password when MFA is enabled.' }, 401);
        }
        if (body.password) {
          net.pwSets.push({ email: PEOPLE[who].email, sid: jwt.session_id, tab });
          for (const [, t] of tokens) if (PEOPLE[t.who].id === jwt.sub && t.sid !== jwt.session_id) net.dead.add(t.sid);
        }
      }
      return json(clone(PEOPLE[who]));
    }
    if (/\/rpc\/rs_patch_practice_cas/.test(p)) return json({ code: 'PGRST202', message: 'Could not find the function public.rs_patch_practice_cas in the schema cache' }, 404);
    if (/\/rpc\/rs_save_practice_cas/.test(p)) {
      if (!jwt) return json({ code: '42501', message: 'permission denied for function rs_save_practice_cas' }, 401);
      const role = PEOPLE[whoOf(jwt.sub)].app_metadata.role;
      if (!['admin', 'superuser'].includes(role) || jwt.aal !== 'aal2') { net.refused.push({ sid: jwt.session_id, aal: jwt.aal, tab }); return json({ code: '42501', message: 'not authorized' }, 403); }
      const a = JSON.parse(q.postData() || '{}');
      net.saves.push({ sid: jwt.session_id, data: a.p_data, tab });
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
  net.store = (p, who, refresh, o) => p.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), net.session(who, refresh, o));
  net.state = p => p.evaluate(() => { const shown = id => { const e = document.getElementById(id); return !!e && e.checkVisibility(); };
    let stored = null; try { stored = JSON.parse(localStorage.getItem('radscheduler-auth') || 'null'); } catch (_) {}
    return { auth: shown('auth'), app: shown('app'), reset: shown('af-reset'), login: shown('af-login'), user: CU ? CU.email : null, stored: stored ? stored.user.email : null,
      mark: localStorage.getItem('rs.recovery') }; });
  net.link = (s, type = '') => `#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer${type ? '&type=' + type : ''}`;
  net.recovery = (who, refresh, o = {}) => net.link(net.session(who, refresh, { aal: 'aal1', method: 'otp', ...o }), 'recovery');
  net.setPassword = async (p, pw = 'Synthetic-Only-2!x') => { await p.fill('#rs-pw', pw); await p.fill('#rs-pw2', pw); await p.locator('#af-reset .abtn').click(); };
  net.err = p => p.evaluate(() => { const e = document.getElementById('aerr'); return e && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
  return net;
}

// ═══ 4. The #error_code message ════════════════════════════════════════════════════════════════════════════════════════
// Anyone can send a link to the app's real address with any error_description; rs-v157 shows it word for word, under the
// app's own red error style, right above the sign-in fields. rs-v156 showed only its own fixed sentence.
test('a crafted error link does not put the sender\'s words on the real sign-in page', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  const words = 'Your account was locked after suspicious activity. To unlock it call the help desk at 555-0100 or go to radsched-help.example';
  await net.open(R, '#error=server_error&error_code=unexpected_failure&error_description=' + encodeURIComponent(words), 'R');
  await R.waitForTimeout(2000);
  const err = await net.err(R);
  note({ type: 'shown', description: JSON.stringify({ err, login: (await net.state(R)).login, url: await R.evaluate(() => location.href) }) });
  expect(err).not.toContain('radsched-help.example');
});

test('markup and a very long error_description in a link: no element is made, the text is short', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await R.addInitScript(() => { window.__pwned = 0; });
  const markup = '<img src=x onerror="window.__pwned=1"><b>bold</b>' + 'A'.repeat(600);
  await net.open(R, '#error_code=bad_oauth_callback&error_description=' + encodeURIComponent(markup), 'R');
  await R.waitForTimeout(2000);
  const r = await R.evaluate(() => { const e = document.getElementById('aerr');
    return { len: e.textContent.length, imgs: e.querySelectorAll('img,b').length, pwned: window.__pwned, overflow: e.scrollWidth > e.clientWidth, w: e.scrollWidth, cw: e.clientWidth }; });
  note({ type: 'shown', description: JSON.stringify(r) });
  expect(r).toMatchObject({ imgs: 0, pwned: 0 });
  expect(r.len).toBeLessThanOrEqual('Sign-in did not complete: '.length + 200);
});

// ═══ 1. The MFA step in _submitNewPassword ═════════════════════════════════════════════════════════════════════════════
// A dialog-free browser: WKWebView without the prompt delegate "behaves as if the user selected the Cancel button"
// (Apple, WKUIDelegate), as some mail apps' in-app browsers are; reset links are opened from mail. Modelled by a prompt
// that returns null without showing anything.
test('where window.prompt shows nothing (an in-app browser), the code is typed on the form and the password is set', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await R.addInitScript(() => { window.prompt = () => null; });
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.fill('#rs-code', '123456');
  await net.setPassword(R); await R.waitForTimeout(2500);
  const codeField = await R.evaluate(() => !!document.querySelector('#af-reset input[autocomplete="one-time-code"], #af-reset input[inputmode="numeric"]'));
  note({ type: 'after 2 presses', description: JSON.stringify({ err: await net.err(R), mfa: net.mfa, codeField, sets: net.pwSets }) });
  expect(net.pwSets.length).toBe(1);
});

test('a verified phone (SMS) factor only: the first press texts the code and says so; the second saves', async ({ context, page }) => {
  test.setTimeout(60000);
  const people = basePeople();
  people.x.factors = [{ id: 'f-ph', factor_type: 'phone', status: 'verified', phone: '15550100000' }];
  const net = await rig(context, page, people);
  net.codes = { 'f-ph': '333333' };
  const R = await context.newPage();
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/sent to your phone by text message/);
  expect(net.pwSets).toEqual([]);
  await R.fill('#rs-code', '333333');
  await R.locator('#af-reset .abtn').click();
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
  note({ type: 'phone factor', description: JSON.stringify({ mfa: net.mfa, sets: net.pwSets }) });
  expect(net.mfa).toEqual(['challenge f-ph', 'verify f-ph 333333']);                // one text message
  expect(net.pwSets.length).toBe(1);
});

test('only an unverified (never finished) factor: no code is asked and the password is set', async ({ context, page }) => {
  test.setTimeout(60000);
  const people = basePeople();
  people.x.factors = [{ id: 'f-u', factor_type: 'totp', status: 'unverified' }];
  const net = await rig(context, page, people);
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
  expect({ dialogs, mfa: net.mfa, sets: net.pwSets.length }).toEqual({ dialogs: 0, mfa: [], sets: 1 });
});

test('the challenge refused (TOTP verification disabled on the server): says so, sends no password, form stays', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  net.hook.challenge = () => ({ status: 422, body: { code: 422, error_code: 'mfa_totp_verify_not_enabled', msg: 'MFA verification is disabled for TOTP' } });
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.fill('#rs-code', '123456');
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/could not be checked \(MFA verification is disabled/);
  expect({ dialogs, sets: net.pwSets.length, refused: net.pwRefused.length, st: await net.state(R) })
    .toMatchObject({ dialogs: 0, sets: 0, refused: 0, st: { reset: true, mark: 'sid-rec-x', stored: 'x@example.com' } });
  await expect(R.locator('#af-reset .abtn')).toHaveText('Save new password');
});

test('the challenge expired before the verify: says so, keeps the code; the next press makes a new challenge and saves', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  let first = true;
  net.hook.verify = () => { if (first) { first = false; return { status: 422, body: { code: 422, error_code: 'mfa_challenge_expired', msg: 'MFA challenge ch-1 has expired, verify against another challenge or create a new challenge.' } }; } return null; };
  const R = await context.newPage();
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.fill('#rs-code', '123456');
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/could not be checked \(MFA challenge .* has expired/);
  expect(await R.inputValue('#rs-code')).toBe('123456');
  expect(await net.err(R)).not.toMatch(/reset link has expired|no longer works/);
  expect(await net.state(R)).toMatchObject({ reset: true, mark: 'sid-rec-x' });
  await R.locator('#af-reset .abtn').click();
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
  expect(net.pwSets).toEqual([{ email: 'x@example.com', sid: 'sid-rec-x', tab: 'R' }]);
});

test('the session refreshed in another tab before the code is sent: verify and save still go', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  const B = await context.newPage(); await net.open(B, '', 'B'); await B.waitForTimeout(1500);   // another tab, the form there too
  await R.fill('#rs-code', '123456');
  const refreshed = await B.evaluate(async () => { const r = await _supabase.auth.refreshSession(); return { err: r.error && r.error.message, rt: r.data?.session?.refresh_token }; });
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 20000 }).toMatchObject({ app: true, user: 'x@example.com' });
  note({ type: 'refresh before the save', description: JSON.stringify({ refreshed, mfa: net.mfa, sets: net.pwSets }) });
  expect(refreshed && refreshed.rt).toBe('rec-x+');
  expect(net.pwSets.length).toBe(1);
});

test('verified, then the save refused (same password): the next press asks no second code', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  let same = true;
  net.hook.user = (method) => { if (method === 'PUT' && same) { same = false; return { status: 422, body: { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' } }; } return null; };
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.fill('#rs-code', '123456');
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/different from the old password/);
  await net.setPassword(R, 'Synthetic-Only-9!z');
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
  expect({ dialogs, mfa: net.mfa, sets: net.pwSets.length }).toEqual({ dialogs: 0, mfa: ['challenge f-x', 'verify f-x 123456'], sets: 1 });
});

// The check reads the factors kept with the stored session (no request). If they are not there (the factor was verified
// after the link was opened: e.g. the administrator finished enrolling on another device), the server's
// "insufficient_aal" is shown as a failure every time and the MFA step is never offered.
test('the stored user lists no factor but the server wants the code: the form asks for it, then saves', async ({ context, page }) => {
  test.setTimeout(60000);
  const people = basePeople();
  people.x.factors = [];                                                           // when the link was opened
  const net = await rig(context, page, people);
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R.waitForTimeout(500);
  expect(await R.locator('#rs-code-row').isVisible()).toBe(false);
  people.x.factors = [{ id: 'f-x', factor_type: 'totp', status: 'verified' }];     // verified since
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toMatch(/uses an authenticator app: enter its 6-digit code/);
  await expect(R.locator('#rs-code-row')).toBeVisible();
  await R.fill('#rs-code', '123456');
  await R.locator('#af-reset .abtn').click();
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
  note({ type: 'after the code', description: JSON.stringify({ dialogs, refused: net.pwRefused.length, mfa: net.mfa }) });
  expect(net.pwSets.length).toBe(1);
});

test('an administrator\'s reset finished on the phone: the form here says the link no longer works', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();
  let dialogs = 0; R.on('dialog', d => { dialogs++; d.dismiss(); });
  await net.open(R, net.recovery('x', 'rec-x'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  net.dead.add('sid-rec-x');
  await R.fill('#rs-code', '123456');
  await net.setPassword(R);
  await expect.poll(() => net.err(R), { timeout: 8000 }).toContain('no longer works');
  expect({ dialogs, st: await net.state(R) }).toMatchObject({ dialogs: 0, st: { reset: false, mark: null, stored: null } });
});

// ═══ 2. _resetLinkGone ═════════════════════════════════════════════════════════════════════════════════════════════════
test('offline, a 503 on the save, a 500 on the reload\'s user read: the reset is kept (form, session, mark)', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const R = await context.newPage();
  await net.open(R, net.recovery('y', 'rec-y'), 'R');
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  net.off = true;
  await net.setPassword(R); await R.waitForTimeout(2500);
  const off = { err: await net.err(R), st: await net.state(R) };
  net.off = false;
  net.hook.user = m => (m === 'PUT' ? { status: 503, body: { message: 'upstream unavailable' } } : null);
  await R.locator('#af-reset .abtn').click(); await R.waitForTimeout(2500);
  const s503 = { err: await net.err(R), st: await net.state(R) };
  net.hook.user = m => (m === 'GET' ? { status: 500, body: { code: 500, error_code: 'unexpected_failure', msg: 'Unexpected failure' } } : null);
  await R.reload({ waitUntil: 'domcontentloaded' }); await R.waitForTimeout(3000);
  const reload500 = { err: await net.err(R), st: await net.state(R) };
  net.hook.user = m => (m === 'GET' ? { status: 429, body: { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' } } : null);
  await R.reload({ waitUntil: 'domcontentloaded' }); await R.waitForTimeout(3000);
  const reload429 = { err: await net.err(R), st: await net.state(R) };
  note({ type: 'transient', description: JSON.stringify({ off, s503, reload500, reload429, logouts: net.logouts }) });
  for (const c of [off, s503, reload500, reload429]) {
    expect(c.err).not.toContain('no longer works');
    expect(c.st).toMatchObject({ reset: true, stored: 'y@example.com', mark: 'sid-rec-y' });
  }
  expect(net.logouts).toEqual([]);
  net.hook.user = null;
  await net.setPassword(R);
  await expect.poll(() => net.state(R), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
});

// An old form's late answer: the reset tab R1's link was ended (finished on the phone), the person presses Save there;
// the answer is slow, and meanwhile a fresh link is opened in R2. _resetLinkGone checks the browser's session when the
// answer comes, finds R2's (marked), and ends it on the server: the fresh link is spent too.
test('an old form\'s late "session not found" leaves a fresh reset link opened meanwhile alone', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  const R1 = await context.newPage();
  await net.open(R1, net.recovery('y', 'rec-y1'), 'R1');
  await expect(R1.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  net.dead.add('sid-rec-y1');
  net.slow = (p, tab, jwt, method) => (tab === 'R1' && method === 'PUT' && /\/auth\/v1\/user/.test(p) ? 4000 : 0);
  await net.setPassword(R1);
  await R1.waitForTimeout(500);
  const R2 = await context.newPage();
  await net.open(R2, net.recovery('y', 'rec-y2'), 'R2');
  await expect(R2.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  await R1.waitForTimeout(5000);
  const after = { r1: await net.err(R1), st: await net.state(R2), logouts: net.logouts, dead2: net.dead.has('sid-rec-y2') };
  await net.setPassword(R2, 'Synthetic-Only-7!q'); await R2.waitForTimeout(2500);
  note({ type: 'fresh link', description: JSON.stringify({ after, r2err: await net.err(R2), r2: await net.state(R2), sets: net.pwSets }) });
  expect(after.dead2).toBe(false);
  expect(net.pwSets.map(s => s.sid)).toEqual(['sid-rec-y2']);
});
