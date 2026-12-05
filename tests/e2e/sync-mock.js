// The two-tab backend of sync-conflict.spec.js, shared for patch-save.spec.js:
// the row lives in localStorage (shared by same-origin tabs, synchronous, so
// the compare-and-swap is atomic across tabs), PostgREST-style saved_at text,
// instant-based CAS, a trigger that mirrors the JSON savedAt, a realtime echo
// of every committed write over a BroadcastChannel, and rs_patch_practice_cas
// through patch-port.js. Inject with installPatchPort(page) first, then
// page.evaluate(installSyncMock).
function installSyncMock() {
  const KEY = '__mock.radscheduler.';
  const lat = (a, b) => new Promise(r => setTimeout(r, a + Math.random() * (b - a)));
  const pgTs = ms => {
    if (ms == null) return null;
    const iso = new Date(ms).toISOString();
    const frac = iso.slice(20, 23).replace(/0+$/, '');
    return iso.slice(0, 19) + (frac ? '.' + frac : '') + '+00:00';
  };
  const readRow = id => { try { return JSON.parse(localStorage.getItem(KEY + id) || 'null'); } catch (_) { return null; } };
  const stats = window.__mockStats = { savedAtGets: 0, fullGets: 0, cas: 0, casOk: 0, casConflict: 0, toasts: 0 };
  const rtOut = new BroadcastChannel('__mock_realtime');
  const emit = id => {
    const r = readRow(id); if (!r) return;
    // __mockRtOversize: what Realtime sends once a change passes its 1,024 KB
    // cap — fields over 64 bytes (the data) are stripped; id + saved_at remain.
    const msg = window.__mockRtOversize
      ? { id, saved_at: pgTs(r.saved_at_ms) }
      : { id, data: r.data, saved_at: pgTs(r.saved_at_ms) };
    // Reaches every OTHER BroadcastChannel object of this name — including the
    // subscription in this same page, like Postgres echoing to the writer.
    rtOut.postMessage(msg);
  };
  window.__mockExternalWrite = (id, mutate) => {
    const r = readRow(id); const d = JSON.parse(r.data); mutate(d);
    const ms = Date.now(); d.savedAt = new Date(ms).toISOString(); d._originTab = 'external-device';
    localStorage.setItem(KEY + id, JSON.stringify({ data: JSON.stringify(d), saved_at_ms: ms }));
    emit(id);
  };
  window.__mockSeed = (id, dataStr, ms) => localStorage.setItem(KEY + id, JSON.stringify({ data: dataStr, saved_at_ms: ms }));
  window.__mockRow = id => { const r = readRow(id); return r ? { saved_at: pgTs(r.saved_at_ms), data: JSON.parse(r.data) } : null; };

  const q = table => {
    let cols = '*', id = null;
    const api = {
      select(c) { cols = c || '*'; return api; },
      eq(col, v) { if (col === 'id') id = v; return api; },
      order() { return api; }, limit() { return api; }, gte() { return api; }, lte() { return api; },
      in() { return api; }, neq() { return api; }, is() { return api; }, range() { return api; },
      async single() {
        if (table !== 'radscheduler') { await lat(20, 50); return { data: null, error: { code: 'PGRST116', message: 'no rows' } }; }
        const wantsData = /(^|,)\s*data\s*(,|$)/.test(cols) || cols === '*';
        if (wantsData) { stats.fullGets++; await lat(80, 160); } else { stats.savedAtGets++; await lat(40, 80); }
        const r = readRow(id);
        if (!r) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
        const out = {};
        if (wantsData) out.data = r.data;
        if (/saved_at/.test(cols) || cols === '*') out.saved_at = pgTs(r.saved_at_ms);
        return { data: out, error: null };
      },
      async maybeSingle() { const r = await api.single(); return { data: r.data, error: null }; },
      then(res, rej) { return lat(20, 50).then(() => ({ data: [], error: null })).then(res, rej); },
    };
    return api;
  };
  const mock = {
    from(table) {
      return Object.assign(q(table), {
        insert: async () => { await lat(20, 50); return { data: null, error: null }; },
        upsert: async () => { await lat(20, 50); return { data: null, error: null }; },
        update() { return { eq: async () => ({ data: null, error: null }) }; },
        delete() { return { eq: async () => ({ data: null, error: null }) }; },
      });
    },
    async rpc(name, args = {}) {
      // rs_patch_practice_cas: the SQL's text rebuild (patch-port.js) + sha256
      // check; counted with the full saves (cas/casOk/casConflict) so every
      // assertion below holds for patch saves too. __mockPatchMissing: the
      // function is not deployed (PostgREST PGRST202 / 404).
      if (name === 'rs_patch_practice_cas') {
        stats.cas++; stats.patch = (stats.patch || 0) + 1;
        await lat(200, 320);
        if (window.__mockPatchMissing) { stats.patchMissing = (stats.patchMissing || 0) + 1; return { data: null, status: 404, error: { code: 'PGRST202', message: 'Could not find the function public.rs_patch_practice_cas(p_expected_saved_at, p_expected_sha256, p_patch, p_practice) in the schema cache' } }; }
        const id = args.p_practice, r = readRow(id);
        const pgRow = r ? { data: r.data, saved_at: r.saved_at_ms } : null;
        const res = await window.__rsPatchPort.apply(pgRow, args, (cur, exp) => cur === (exp == null ? null : Date.parse(exp)));
        if (res.error) return { data: null, error: res.error };
        if (res.data) {
          if (res.data.conflict) { stats.casConflict++; return { data: { ok: false, conflict: true, current_saved_at: pgTs(res.data.current_saved_at) }, error: null }; }
          if (res.data.mismatch) stats.patchMismatch = (stats.patchMismatch || 0) + 1;
          return { data: res.data, error: null };
        }
        const now = readRow(id);                              // the sha256 was async: re-check, then write (sync)
        if (!now || now.saved_at_ms !== r.saved_at_ms) { stats.casConflict++; return { data: { ok: false, conflict: true, current_saved_at: pgTs(now ? now.saved_at_ms : null) }, error: null }; }
        let ms = Date.now(); try { const t = Date.parse(JSON.parse(res.text).savedAt); if (!isNaN(t)) ms = t; } catch (_) {}
        localStorage.setItem(KEY + id, JSON.stringify({ data: res.text, saved_at_ms: ms }));
        stats.casOk++; stats.patchOk = (stats.patchOk || 0) + 1;
        setTimeout(() => emit(id), 70);
        return { data: { ok: true, saved_at: pgTs(ms) }, error: null };
      }
      if (name !== 'rs_save_practice_cas') { await lat(20, 50); return { data: null, error: null }; }
      stats.cas++;
      await lat(200, 320);
      const id = args.p_practice, r = readRow(id);           // atomic from here (sync)
      const cur = r ? r.saved_at_ms : null;
      const exp = args.p_expected_saved_at == null ? null : Date.parse(args.p_expected_saved_at);
      if (cur !== exp) { stats.casConflict++; return { data: { ok: false, conflict: true, current_saved_at: pgTs(cur) }, error: null }; }
      let ms = Date.now(); try { const t = Date.parse(JSON.parse(args.p_data).savedAt); if (!isNaN(t)) ms = t; } catch (_) {}
      localStorage.setItem(KEY + id, JSON.stringify({ data: args.p_data, saved_at_ms: ms }));
      stats.casOk++;
      setTimeout(() => emit(id), 70);
      return { data: { ok: true, saved_at: pgTs(ms) }, error: null };
    },
    channel() {
      const subs = []; let rtIn = null;
      const ch = {
        on(_evt, _filter, cb) { if (typeof cb === 'function') subs.push(cb); return ch; },
        subscribe(statusCb) {
          rtIn = new BroadcastChannel('__mock_realtime');
          const deliver = m => setTimeout(() => subs.forEach(cb => { try { cb({ eventType: 'UPDATE', new: m }); } catch (_) {} }), 90);
          rtIn.onmessage = ev => deliver(ev.data);
          setTimeout(() => { try { statusCb && statusCb('SUBSCRIBED'); } catch (_) {} }, 40);
          return ch;
        },
        unsubscribe() { try { rtIn && rtIn.close(); } catch (_) {} return Promise.resolve('ok'); },
        track: async () => {}, untrack: async () => {}, send: async () => {}, presenceState: () => ({}),
      };
      return ch;
    },
    removeChannel: async c => { try { c && c.unsubscribe && c.unsubscribe(); } catch (_) {} },
    functions: { invoke: async () => ({ data: null, error: { message: 'mock' } }) },
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }),
        listFactors: async () => ({ data: { totp: [{ id: 'e2e-totp', factor_type: 'totp', status: 'verified' }] }, error: null }),
      },
    },
  };
  _supabase = mock;
  _initSupabase = () => mock;
  _initAuthClient = () => mock;
  doLogout = async () => {};
  _initPresence = () => {};
  _startAutoRefreshTrafficLoop = () => {};
  _bootOnCallReminders = () => {};
  fsTryRestoreAutosave = () => {};
  _runDailyBackupIfDue = () => {};
  if (typeof _prBootWatcher === 'function') _prBootWatcher = () => {};
  const realToast = _toast;
  _toast = function () { stats.toasts++; return realToast.apply(this, arguments); };
}

module.exports = { installSyncMock };
