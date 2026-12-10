// rs-v155: signing out in one tab signs out every tab of the browser, also one opened from a stored sign-in
// (it never listened before) and also when the server cannot be told (offline). Real vendored supabase-js,
// a fake auth / REST server (every request to a non-local host is answered here), tabs of one browser.
// Synthetic people and data only. The first two tests fail on rs-v154; the rest are the review of that change
// (each says what rs-v154 and the first rs-v155 draft did).
const { test, expect } = require('@playwright/test');

async function twoTabs(context, page) {
  const net = { off: false, log: [], row: null, n: 0 }, now = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const user = { id: 'u1', aud: 'authenticated', email: 'e2e@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'E2E', last: 'User' } };
  const session = refresh => ({ access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp: now + 3600, aal: 'aal2', amr: [], session_id: 's1', role: 'authenticated' })}.sig`,
    refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user });
  await context.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await context.routeWebSocket(/.*/, () => {});                                   // opens, and never answers
  await context.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()); net.log.push(u.pathname);
    if (net.off || !/supabase\.co$/.test(u.hostname)) return r.abort('internetdisconnected');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
    if (/\/logout/.test(u.pathname)) return r.fulfill({ status: 204, headers: cors }).catch(() => {});
    if (/\/token/.test(u.pathname)) return json(session('refreshed-' + ++net.n));
    if (/\/auth\/v1\/user/.test(u.pathname)) return json(user);
    if (/\/rest\/v1\/radscheduler$/.test(u.pathname) && q.method() === 'GET') return /vnd.pgrst.object/.test(q.headers().accept || '') ? json(net.row) : json([net.row]);
    if (/\/rpc\/rs_save_practice_cas/.test(u.pathname)) return json({ ok: false, conflict: true, current_saved_at: net.row.saved_at });
    return json(q.method() === 'GET' ? [] : {});
  });
  const open = async p => {
    await p.goto('/index.html?e2e=real', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  };
  await open(page);
  await page.waitForTimeout(400);                                                 // the sign-in page
  const at = '2026-12-01T10:00:00.000Z';
  net.row = await page.evaluate(at => {
    S.physicians = [{ id: 1, first: 'T', last: 'Dray', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } }];
    return { id: 'main', data: JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users: [], savedAt: at, _schemaVersion: _SCHEMA_VERSION })), saved_at: at };
  }, at);
  // Tab A signs in as the sign-in form does: the client stores the session, then the app starts.
  net.signIn = async (p, refresh) => {
    await p.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), session(refresh));
    await p.evaluate(async u => { _hydrateUserFromSession(u); await launchApp(); }, user);
  };
  net.state = p => p.evaluate(() => { const shown = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    return { auth: shown('auth'), app: shown('app'), user: !!CU, schedule: shown('app') && !!document.querySelector('#app .page.on') }; });
  // A sign-in through the client itself (as the sign-in form's), which the client announces to the other tabs.
  net.clientSignIn = (p, refresh) => p.evaluate(s => _initAuthClient().auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token }), session(refresh));
  net.tabB = async () => {                                                        // a second tab, opened from the stored sign-in
    const b = await context.newPage(); await open(b);
    await expect.poll(() => net.state(b), { timeout: 15000 }).toMatchObject({ app: true, user: true });
    return b;
  };
  return net;
}
const OUT = { auth: true, app: false, user: false, schedule: false };

test('signing out in one tab signs out a tab that was opened from the stored sign-in', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await twoTabs(context, page);
  await net.signIn(page, 'first');
  const b = await net.tabB();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => net.state(page), { timeout: 12000 }).toEqual(OUT);
  await expect.poll(() => net.state(b), { timeout: 12000 }).toEqual(OUT);         // rs-v154: the schedule stayed open in tab B
  expect(await b.evaluate(() => localStorage.getItem('radscheduler-auth'))).toBeNull();
  await b.reload({ waitUntil: 'domcontentloaded' }); await b.waitForTimeout(1500);
  expect(await net.state(b)).toEqual(OUT);                                        // and a reload asks for the password
});

test('offline, a sign-out the server never hears of still signs out the other tab', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await twoTabs(context, page);
  await net.signIn(page, 'first');
  const b = await net.tabB();
  net.off = true;                                                                 // no network: the client tells no other tab
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => net.state(page), { timeout: 15000 }).toEqual(OUT);
  await expect.poll(() => net.state(b), { timeout: 15000 }).toEqual(OUT);         // rs-v154: tab B kept the schedule open
  // Back online, signing in again in tab A opens tab B too, as for a tab that started on the sign-in page.
  net.off = false; await net.clientSignIn(page, 'second');
  await expect.poll(() => net.state(page)).toMatchObject({ app: true, user: true });
  await expect.poll(() => net.state(b), { timeout: 15000 }).toMatchObject({ app: true, user: true });
});

// ── The review: a sign-out that comes from elsewhere ends nothing in this browser but this tab ────────────────────────
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const unb64 = s => { try { return JSON.parse(Buffer.from(s, 'base64url').toString()); } catch (_) { return null; } };
const PEOPLE = {
  x: { id: 'u1', aud: 'authenticated', email: 'x@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Xa', last: 'One' } },
  y: { id: 'u2', aud: 'authenticated', email: 'y@example.com', app_metadata: { role: 'superuser', practiceId: 'main' }, user_metadata: { first: 'Yo', last: 'Two' } },
};
const now = () => Math.floor(Date.now() / 1000);

async function rig(context, page) {
  const net = { off: false, slow: () => 0, log: [], logouts: [], saves: [], dead: new Set(), n: 0, row: null };
  const tokens = new Map();                                                        // refresh token -> { who, sid, next, at }
  net.session = (who, refresh, exp = now() + 3600, sid = 'sid-' + refresh) => {
    if (!tokens.has(refresh)) tokens.set(refresh, { who, sid, next: null, at: 0 });
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PEOPLE[who].id, exp, aal: 'aal2', amr: [], session_id: sid, role: 'authenticated', n: ++net.n })}.sig`,
      refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: PEOPLE[who] };
  };
  const bearer = q => { const a = (q.headers().authorization || '').split(' ')[1] || ''; const p = unb64(a.split('.')[1] || ''); return p && p.session_id ? p : null; };
  await context.addInitScript(() => { window.__RS_E2E_DISABLE_SW = true; });
  await context.routeWebSocket(/.*/, () => {});                                   // opens, and never answers
  await context.route(u => u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()), jwt = bearer(q), p = u.pathname;
    net.log.push({ p, sid: jwt && jwt.session_id, t: Date.now() });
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
    if (/\/auth\/v1\/token/.test(p)) {
      const body = JSON.parse(q.postData() || '{}');
      if (u.searchParams.get('grant_type') === 'password') {
        const who = Object.keys(PEOPLE).find(k => PEOPLE[k].email === body.email);
        return who ? json(net.session(who, `pw-${who}-${net.n + 1}`)) : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
      }
      const t = tokens.get(body.refresh_token);
      if (!t || net.dead.has(t.sid)) return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }, 400);
      if (t.next) {                                                                // GoTrue: a reuse within 10 s gets the active token, later ends the session
        let a = body.refresh_token; while (tokens.get(a).next) a = tokens.get(a).next;
        if (Date.now() - t.at < 10000) return json(net.session(t.who, a, now() + 3600, t.sid));
        net.dead.add(t.sid);
        return json({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }, 400);
      }
      t.next = `${body.refresh_token}+`; t.at = Date.now();
      return json(net.session(t.who, t.next, now() + 3600, t.sid));
    }
    if (/\/auth\/v1\/user/.test(p)) {
      if (!jwt) return json({ code: 401, msg: 'no session' }, 401);
      if (net.dead.has(jwt.session_id)) return json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
      return json(Object.values(PEOPLE).find(x => x.id === jwt.sub));
    }
    if (/\/rpc\/rs_patch_practice_cas/.test(p)) return json({ code: 'PGRST202', message: 'Could not find the function public.rs_patch_practice_cas in the schema cache' }, 404);
    if (/\/rpc\/rs_save_practice_cas/.test(p)) {                                   // the anon key may not save (as the real grant)
      if (!jwt) return json({ code: '42501', message: 'permission denied for function rs_save_practice_cas' }, 401);
      const a = JSON.parse(q.postData() || '{}');
      net.saves.push({ sid: jwt.session_id, data: a.p_data });
      if (+new Date(a.p_expected_saved_at) !== +new Date(net.row.saved_at)) return json({ ok: false, conflict: true, current_saved_at: net.row.saved_at });
      const at = new Date().toISOString(); net.row = { id: 'main', data: a.p_data, saved_at: at };
      return json({ ok: true, saved_at: at });
    }
    if (/\/rest\/v1\/radscheduler$/.test(p) && q.method() === 'GET') return /vnd.pgrst.object/.test(q.headers().accept || '') ? json(net.row) : json([net.row]);
    return json(q.method() === 'GET' ? [] : {});
  });
  net.open = async (p, hash = '') => {
    await p.goto('/index.html?e2e=real' + hash, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => typeof window.launchApp === 'function' && typeof _endSession === 'function');
  };
  await net.open(page);
  await page.waitForTimeout(400);
  const at = '2026-12-01T10:00:00.000Z';
  net.row = await page.evaluate(at => {
    S.physicians = [{ id: 1, first: 'T', last: 'Dray', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } },
      { id: 2, first: 'T', last: 'Nash', role: 'DR', drFte: 1, irFte: 0, drSubs: [], irSubs: [], allowedSites: [], shiftElig: { s1: true } }];
    return { id: 'main', data: JSON.stringify(Object.assign(_buildPersistedPayload('online'), { users: [], savedAt: at, _schemaVersion: _SCHEMA_VERSION })), saved_at: at };
  }, at);
  net.store = (p, who, refresh, exp) => p.evaluate(s => localStorage.setItem('radscheduler-auth', JSON.stringify(s)), net.session(who, refresh, exp));
  net.state = p => p.evaluate(() => { const shown = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    let stored = null; try { stored = JSON.parse(localStorage.getItem('radscheduler-auth') || 'null'); } catch (_) {}
    return { auth: shown('auth'), app: shown('app'), user: CU ? CU.email : null, stored: stored ? stored.user.email : null }; });
  net.tab = async (p = null) => {                                                  // a tab opened from the stored sign-in
    p = p || await context.newPage(); await net.open(p);
    await expect.poll(() => net.state(p), { timeout: 15000 }).toMatchObject({ app: true, user: 'x@example.com' });
    await p.waitForTimeout(500);
    return p;
  };
  net.formSignIn = async (p, who) => {                                             // the sign-in form, as a person uses it
    await p.fill('#li-email', PEOPLE[who].email); await p.fill('#li-pw', 'Synthetic-Only-1!');
    await p.locator('#af-login .abtn').first().click();
  };
  net.edited = () => (net.saves.find(s => /Edited-in-A/.test(s.data)) ? 'saved' : 'not saved');
  net.link = (s, type = '') => `#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer${type ? '&type=' + type : ''}`;
  return net;
}

test('a tab held by an open dialog, let go after the person signed out and a colleague signed in in another tab, leaves that sign-in alone', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page), B = await net.tab();
  let held = null;
  A.on('dialog', d => { held = d; });
  await A.evaluate(() => { setTimeout(() => { window.__ans = confirm('Assign anyway?'); }, 0); });   // one of the app's native confirm() questions
  await expect.poll(() => !!held).toBe(true);
  await B.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject({ auth: true, app: false, user: null, stored: null });
  await net.formSignIn(B, 'y');                                                    // a colleague signs in at the same computer
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com', stored: 'y@example.com' });
  await B.waitForTimeout(1000);
  await held.accept();                                                             // back in tab A, the question is answered
  await A.waitForTimeout(4000);
  // rs-v154: tab A never heard the sign-out and kept its person on screen (on the colleague's session).
  // First rs-v155 draft: tab A heard the old sign-out late, saw the browser's storage of before (some 50 ms), and its
  // sign-out removed the colleague's session; with that undone, it opened on the late SIGNED_IN and its client sent
  // the ended session, got session_not_found and removed the colleague's session all the same. Tab B was signed out.
  expect(await net.state(B)).toMatchObject({ app: true, user: 'y@example.com', stored: 'y@example.com' });
  expect(net.logouts.filter(l => l.sub === PEOPLE.y.id)).toEqual([]);
  expect((await net.state(A)).user).not.toBe('x@example.com');                     // tab A is out (it opens as the colleague, as any signed-out tab)
});

test('a tab still sending its last edit when a colleague signs in ends neither their sign-in nor their sessions elsewhere', async ({ context, page }) => {
  test.setTimeout(90000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page), B = await net.tab();
  net.slow = p => (/rs_save_practice_cas/.test(p) ? 3500 : 0);                    // a large practice row on a slow uplink
  await A.evaluate(() => { S.physicians[0].last = 'Edited-in-A'; triggerSave(); });
  await B.getByRole('button', { name: 'Sign Out' }).click();                      // within the 1.5 s before tab A sends it
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject({ auth: true, user: null, stored: null });
  await net.formSignIn(B, 'y');                                                    // a colleague, with the browser's saved password
  await expect.poll(() => net.state(B), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com' });
  await B.waitForTimeout(6000);
  // rs-v154: tab A never heard the sign-out and kept its person on screen.
  // First rs-v155 draft: tab A's forced sign-out waited on its save, then signed out the session it found in the
  // browser - the colleague's - on the server with scope global (every device), and removed it here.
  expect(net.logouts.filter(l => l.sub === PEOPLE.y.id)).toEqual([]);
  expect(await net.state(B)).toMatchObject({ app: true, user: 'y@example.com', stored: 'y@example.com' });
  // Tab A is signed out; once signed out it follows the colleague's sign-in like any signed-out tab of the browser.
  expect((await net.state(A)).user).not.toBe('x@example.com');
  expect(net.saves.filter(s => /^sid-pw-y/.test(s.sid) && /Edited-in-A/.test(s.data))).toEqual([]);   // never saved as the colleague
});

test('the password-reset link opens the new-password form', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const R = await context.newPage();                                               // the link from the e-mail opens a new tab
  await net.open(R, net.link(net.session('x', 'rec1'), 'recovery'));
  // rs-v154 and the first rs-v155 draft: the app's client reads the link while the page script runs; its fetch wrapper
  // read S before `let S` (ReferenceError), and the login-screen preload client took the link under its own key.
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  expect(await R.evaluate(() => Object.keys(localStorage).filter(k => /auth/.test(k)))).toEqual(['radscheduler-auth']);
  expect(await net.state(R)).toMatchObject({ auth: true, app: false, user: null });
});

test('a sign-in link (SSO, magic link, invite) opens the app', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  const L = await context.newPage();
  await net.open(L, net.link(net.session('x', 'link1')));
  await expect.poll(() => net.state(L), { timeout: 15000 }).toMatchObject({ auth: false, app: true, user: 'x@example.com', stored: 'x@example.com' });   // rs-v154: the sign-in page
  expect(await L.evaluate(() => Object.keys(localStorage).filter(k => /auth/.test(k)))).toEqual(['radscheduler-auth']);
});

test('a reset link opened in a new tab leaves a signed-in tab and its last edit alone', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page);
  const R = await context.newPage();
  await A.evaluate(() => { S.physicians[0].last = 'Edited-in-A'; triggerSave(); });   // an edit, 1.5 s before its save
  await net.open(R, net.link(net.session('x', 'rec1'), 'recovery'));
  await expect(R.locator('#af-reset')).toBeVisible({ timeout: 8000 });
  // First rs-v155 draft (once the link worked): PASSWORD_RECOVERY reached tab A too, which set CU = null and showed
  // the reset form there, with no save: the edit never left the tab.
  await expect.poll(net.edited, { timeout: 10000 }).toBe('saved');
  expect(await net.state(A)).toMatchObject({ auth: false, app: true, user: 'x@example.com' });
});

test("a colleague's sign-in link opened while a tab is signed in signs that tab out; it saves nothing with their session", async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page);
  const L = await context.newPage();                                               // a colleague opens a magic / invite link here
  await net.open(L, net.link(net.session('y', 'ylink'), 'magiclink'));
  await expect.poll(() => net.state(L), { timeout: 15000 }).toMatchObject({ app: true, user: 'y@example.com', stored: 'y@example.com' });
  await A.evaluate(() => { S.physicians[0].last = 'Edited-in-A'; triggerSave(); });
  await A.waitForTimeout(3000);
  // rs-v154 and the first rs-v155 draft (once the link worked): tab A ignored SIGNED_IN while signed in, kept showing
  // its person and saved their edits with the colleague's session (the browser holds one).
  expect(await net.state(A)).toMatchObject({ auth: true, app: false, user: null, stored: 'y@example.com' });
  expect(net.saves.filter(s => s.sid === 'sid-ylink' && /Edited-in-A/.test(s.data))).toEqual([]);
});

test('a stored sign-in the server already ended: the sign-out lands inside launchApp, which stops there', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  net.dead.add('sid-r1');                                                          // e.g. Sign Out on another device (scope global)
  await net.open(page);
  await page.waitForTimeout(6000);
  // rs-v154: the schedule opened with no session behind it. First rs-v155 draft: the sign-in page, but launchApp went
  // on after the sign-out: the practice row applied, leader election and the poll started in the signed-out tab.
  expect(await net.state(page)).toMatchObject({ auth: true, app: false, user: null, stored: null });
  expect(await page.evaluate(() => ({ physicians: S.physicians.length, leaderTimer: !!_leaderHbTimer, channel: !!_bc, poll: !!_pollInterval })))
    .toEqual({ physicians: 0, leaderTimer: false, channel: false, poll: false });
});

test('two tabs wake with an old access token and refresh at once: nobody is signed out', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page), B = await net.tab();
  await net.store(A, 'x', 'r1', now() - 60);
  await Promise.all([A, B].map(p => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))));   // each client re-reads and refreshes
  await A.waitForTimeout(3000);
  for (const p of [A, B]) expect(await net.state(p)).toMatchObject({ app: true, user: 'x@example.com', stored: 'x@example.com' });
  await A.evaluate(() => { S.physicians[0].last = 'Edited-in-A'; triggerSave(); });
  await expect.poll(net.edited, { timeout: 10000 }).toBe('saved');
  expect(net.logouts).toEqual([]);
});

test('the same person coming back to a tab stays signed in with their edit, also when the users list spells the email differently', async ({ context, page }) => {
  test.setTimeout(60000);
  const net = await rig(context, page);
  await net.store(page, 'x', 'r1');
  const A = await net.tab(page);
  await A.evaluate(() => { window.__ev = []; _initAuthClient().auth.onAuthStateChange(e => window.__ev.push(e));
    CU.email = 'X@Example.com';                                                    // e.g. as the practice's users list has it
    S.physicians[0].last = 'Edited-in-A'; triggerSave(); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
  await expect.poll(() => A.evaluate(() => window.__ev.filter(e => e === 'SIGNED_IN').length), { timeout: 10000 }).toBeGreaterThan(0);   // the client says SIGNED_IN again
  await A.waitForTimeout(3000);
  // A first rs-v155 draft compared emails: it signed this tab out and dropped the edit each time it came back into view.
  expect(await net.state(A)).toMatchObject({ app: true, user: 'X@Example.com', stored: 'x@example.com' });
  await expect.poll(net.edited, { timeout: 10000 }).toBe('saved');
  expect(net.logouts).toEqual([]);
});
