const { expect } = require('@playwright/test');
const { installPatchPort, PATCH_MISSING } = require('./patch-port');

const SUPABASE_HOST = 'https://tpbgwvisikbuqhmlqtky.supabase.co';

async function installNetworkMocks(page) {
  await page.route(`${SUPABASE_HOST}/auth/v1/token**`, route => route.fulfill({
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }),
  }));
  await page.route(`${SUPABASE_HOST}/rest/v1/**`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: route.request().method() === 'GET' ? '[]' : '{}',
  }));
  await page.route(`${SUPABASE_HOST}/functions/v1/**`, route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Expected without credentials' }),
  }));
}

async function openApp(page, path = '/index.html?e2e=1', options = {}) {
  await installNetworkMocks(page);
  if (!options.serviceWorker) {
    await page.addInitScript(() => {
      window.__RS_E2E_DISABLE_SW = true;
    });
  }
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.launchApp === 'function' && typeof window.renderSystemHealth === 'function');
}

// The mock serves rs_patch_practice_cas with the same text rebuild as the SQL
// (patch-port.js) and checks the sha256, so every spec that saves runs on patch
// saves. patchMissing: true (or window.__rsMockPatchMissing = true later) makes
// the function "not deployed" — PostgREST's PGRST202 / 404.
async function installSyntheticSupabase(page, { session = null, aal = 'aal2', mfaFactors = null, patchMissing = false } = {}) {
  await installPatchPort(page);
  await page.evaluate(({ session, aal, mfaFactors, patchMissing, PATCH_MISSING }) => {
    window.__rsMockPatchMissing = !!patchMissing;
    const mockRows = [];
    const mockAuditRows = [];
    const mockBackupRows = [];
    const mockTelemetryRows = [];
    let currentAal = aal || 'aal2';
    const factors = mfaFactors || [{ id: 'e2e-totp', factor_type: 'totp', status: 'verified' }];
    const rowsFor = tableName => {
      if (tableName === 'radscheduler_audit') return mockAuditRows;
      if (tableName === 'radscheduler_backups') return mockBackupRows;
      if (tableName === 'radscheduler_telemetry') return mockTelemetryRows;
      if (tableName === 'radscheduler') return mockRows;
      return [];
    };
    const replaceById = (store, row) => {
      if (!row || row.id === undefined || row.id === null) {
        store.push(row);
        return;
      }
      const idx = store.findIndex(existing => String(existing?.id) === String(row.id));
      if (idx >= 0) store[idx] = { ...store[idx], ...row };
      else store.push(row);
    };
    const makeQuery = initialRows => {
      let rows = (initialRows || []).slice();
      const api = {
        eq(column, value) {
          rows = rows.filter(row => String(row?.[column]) === String(value));
          return api;
        },
        order(column, opts = {}) {
          rows = rows.slice().sort((a, b) => {
            const av = a?.[column] || '';
            const bv = b?.[column] || '';
            return opts.ascending ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
          });
          return api;
        },
        then(resolve, reject) {
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
        limit: async n => ({ data: rows.slice(0, n), error: null }),
        single: async () => ({ data: rows[0] || null, error: rows[0] ? null : { message: 'mocked no row' } }),
        maybeSingle: async () => ({ data: rows[0] || null, error: null }),
      };
      return api;
    };
    const tableApi = tableName => ({
      select() {
        return makeQuery(rowsFor(tableName));
      },
      order: async () => ({ data: [], error: null }),
      limit: async () => ({ data: [], error: null }),
      insert: async payload => {
        const rows = Array.isArray(payload) ? payload : [payload];
        rowsFor(tableName).push(...rows);
        return { data: payload, error: null };
      },
      upsert: async payload => {
        const rows = Array.isArray(payload) ? payload : [payload];
        const store = rowsFor(tableName);
        rows.forEach(row => replaceById(store, row));
        return { data: payload, error: null };
      },
      delete() {
        return {
          eq: async (column, value) => {
            const store = rowsFor(tableName);
            for (let i = store.length - 1; i >= 0; i--) {
              if (String(store[i]?.[column]) === String(value)) store.splice(i, 1);
            }
            return { data: null, error: null };
          },
        };
      },
    });
    const saveLog = [];      // one entry per save RPC: { fn, ok, bytes, … }
    const mock = {
      __saveLog: saveLog,
      __rows: mockRows,
      __auditRows: mockAuditRows,
      __backupRows: mockBackupRows,
      __telemetryRows: mockTelemetryRows,
      from(tableName) {
        return tableApi(tableName);
      },
      async rpc(name, args = {}) {
        if (name === 'rs_patch_practice_cas') {
          const id = args.p_practice;
          const existing = mockRows.find(row => String(row?.id) === String(id));
          const ops = (args.p_patch && Array.isArray(args.p_patch.ops)) ? args.p_patch.ops : [];
          const entry = { fn: 'patch', bytes: JSON.stringify(args.p_patch || null).length, ops: ops.length,
            // per op: "key:set", "key:del" or "key:a(p<put>,d<del>,+<add>[,i<ins>][,t<trim>])"
            kinds: ops.map(o => o.k + ':' + ('set' in o ? 'set' : 'del' in o ? 'del'
              : `a(p${(o.a.put || []).length},d${(o.a.del || []).length},+${(o.a.add || []).length}${(o.a.ins || []).length ? ',i' + o.a.ins.length : ''}${o.a.trim ? ',t' + o.a.trim : ''})`)) };
          if (window.__rsMockRecordCases) entry.case = { stored: existing ? existing.data : null, patch: args.p_patch, sha: args.p_expected_sha256 };
          saveLog.push(entry);
          if (window.__rsMockPatchMissing) { entry.result = 'missing-fn'; return JSON.parse(JSON.stringify(PATCH_MISSING)); }
          const res = await window.__rsPatchPort.apply(existing ? { data: existing.data, saved_at: existing.saved_at || null } : null, args,
            (a, b) => (a || null) === (b || null));
          if (res.error || res.data) {
            entry.result = res.error ? 'error' : (res.data.conflict ? 'conflict' : res.data.mismatch ? 'mismatch' : res.data.missing ? 'missing' : 'other');
            return { data: res.data || null, error: res.error || null };
          }
          let parsed = {};
          try { parsed = JSON.parse(res.text); } catch (_) {}
          const savedAt = parsed.savedAt || new Date().toISOString();      // the trigger: saved_at from savedAt
          replaceById(mockRows, { id, data: res.text, saved_at: savedAt });
          entry.result = 'ok';
          if (entry.case) entry.case.expected = res.text;
          return { data: { ok: true, saved_at: savedAt }, error: null };
        }
        if (name === 'rs_save_practice_cas') {
          const id = args.p_practice;
          const existing = mockRows.find(row => String(row?.id) === String(id));
          const current = existing?.saved_at || null;
          const expected = args.p_expected_saved_at || null;
          if (current !== expected) {
            saveLog.push({ fn: 'full', bytes: String(args.p_data || '').length, result: 'conflict' });
            return { data: { ok: false, conflict: true, current_saved_at: current }, error: null };
          }
          let parsed = {};
          try { parsed = JSON.parse(args.p_data); } catch (_) {}
          const savedAt = parsed.savedAt || new Date().toISOString();
          replaceById(mockRows, { id, data: args.p_data, saved_at: savedAt });
          saveLog.push({ fn: 'full', bytes: String(args.p_data || '').length, result: 'ok' });
          return { data: { ok: true, saved_at: savedAt }, error: null };
        }
        return { data: null, error: null };
      },
      channel() {
        return {
          on() { return this; },
          subscribe() { return this; },
        };
      },
      removeChannel: async () => {},
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session }, error: null }),
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({
            data: { currentLevel: currentAal, nextLevel: 'aal2' },
            error: null,
          }),
          listFactors: async () => ({
            data: { totp: factors.filter(f => (f.factor_type || 'totp') === 'totp') },
            error: null,
          }),
          challenge: async ({ factorId }) => ({
            data: { id: `challenge-${factorId || 'factor'}` },
            error: null,
          }),
          verify: async ({ code }) => {
            if (code !== '123456') return { data: null, error: { message: 'Invalid MFA code' } };
            currentAal = 'aal2';
            return { data: { access_token: 'mock-token' }, error: null };
          },
          enroll: async () => ({
            data: {
              id: 'e2e-enrolled',
              type: 'totp',
              totp: { qr_code: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', secret: 'E2ESECRET' },
            },
            error: null,
          }),
        },
      },
    };
    // Tests that deliver a remote revision model a tab whose earlier edits have
    // reached the server. Use the app's save path so its draft guard stays active.
    mock.__flushFixtureEdits = async () => {
      const deadline = performance.now() + 5000;
      while (_isSaving && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      if (_isSaving) throw new Error('Timed out waiting for the synthetic practice save.');
      if (_hasUnsavedChanges && !await _pushToSupabase()) throw new Error('Could not save the synthetic practice before the remote update.');
      if (_saveConflict || _hasUnsavedChanges) throw new Error('The synthetic practice still has a pending draft.');
    };
    mock.__deliverRevision = payload => {
      // Keep consecutive deliveries distinct even when Playwright freezes Date.
      const savedAt = new Date(Math.max(Date.now(), Date.parse(S._remoteSavedAt) || 0) + 1).toISOString();
      const text = JSON.stringify({ ...payload, savedAt });
      replaceById(mockRows, { id: _ROW_ID, data: text, saved_at: savedAt });
      const revision = JSON.parse(text);
      revision._dbSavedAt = savedAt;
      _rsRowText.set(revision, text);
      if (!_applyRemoteData(revision) || S._remoteSavedAt !== savedAt) throw new Error('The clean tab did not apply the synthetic remote revision.');
    };
    mock.__setAal = next => { currentAal = next; };
    window.__rsMockSupabase = mock;
    _supabase = mock;
    _initSupabase = () => mock;
    _initAuthClient = () => mock;
    doLogout = async () => {};
    _pullFromSupabase = async () => null;
    _initLeaderElection = () => {};
    _initPresence = () => {};
    _startAutoRefreshTrafficLoop = () => {};
    _bootOnCallReminders = () => {};
    fsTryRestoreAutosave = () => {};
    _runDailyBackupIfDue = () => {};
  }, { session, aal, mfaFactors, patchMissing, PATCH_MISSING });
}

async function launchSyntheticUser(page, role = 'superuser', options = {}) {
  await installSyntheticSupabase(page, options);
  await page.evaluate(async role => {
    const fallback = { id: 'e2e-user', email: 'e2e@example.com', role, first: 'E2E', last: 'User', practiceId: 'main' };
    const base = (USERS || []).find(u => u.role === role) || (USERS || [])[0] || fallback;
    CU = { ...base, role, first: base.first || 'E2E', last: base.last || 'User', practiceId: 'main' };
    _ROW_ID = 'main';
    _PRACTICE_ID = 'main';
    _PRACTICES = [{ id: 'main', name: 'E2E Practice' }];
    const launch = globalThis.launchApp || Function('return typeof launchApp === "function" ? launchApp : null')();
    launch._running = false;
    await launch();
    document.getElementById('auth').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
    const privileged = role === 'admin' || role === 'superuser';
    document.querySelectorAll('.admin-only').forEach(el => {
      if (el.classList.contains('page')) {
        el.style.display = privileged ? '' : 'none';
      } else {
        el.style.display = privileged ? 'block' : 'none';
      }
    });
  }, role);
}

async function openToolsOps(page) {
  await page.evaluate(() => {
    const getFn = name => globalThis[name] || Function(`return typeof ${name} === "function" ? ${name} : null`)();
    const fallback = { id: 'e2e-user', email: 'e2e@example.com', role: 'superuser', first: 'E2E', last: 'User', practiceId: 'main' };
    const base = (USERS || [])[0] || fallback;
    localStorage.setItem('rs.toolsTab', 'ops');

    CU = { ...base, role: 'superuser', first: base.first || 'E2E', last: base.last || 'User', practiceId: 'main' };
    _ROW_ID = 'main';
    _PRACTICE_ID = 'main';
    _PRACTICES = [{ id: 'main', name: 'E2E Practice' }];

    const renderHealth = getFn('renderSystemHealth');
    const auth = document.getElementById('auth');
    const app = document.getElementById('app');
    if (auth) auth.style.display = 'none';
    if (app) app.style.display = 'flex';
    document.querySelectorAll('.page').forEach(page => {
      page.classList.remove('on');
      page.style.display = 'none';
    });
    const pageTools = document.getElementById('page-tools');
    if (pageTools) {
      pageTools.classList.add('on');
      pageTools.style.display = '';
      pageTools.setAttribute('data-active-tab', 'ops');
      pageTools.querySelectorAll('[data-tools-tab]').forEach(card => {
        card.style.display = card.getAttribute('data-tools-tab') === 'ops' ? '' : 'none';
      });
    }
    document.querySelectorAll('.snav-item').forEach(item => {
      item.classList.toggle('on', item.getAttribute('data-pg') === 'tools');
    });
    document.querySelectorAll('#tools-subnav .tab').forEach(tab => {
      tab.classList.toggle('on', tab.getAttribute('data-tt') === 'ops');
    });
    renderHealth(true);
  });
  await expect(page.locator('#page-tools')).toBeVisible();
  await expect(page.locator('#sys-health-result')).toBeVisible();
}

module.exports = {
  installNetworkMocks,
  installSyntheticSupabase,
  launchSyntheticUser,
  openApp,
  openToolsOps,
};
