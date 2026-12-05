// A JavaScript port of public.rs_patch_practice_cas's text rebuild
// (supabase/migrations/20261205000000_rs_patch_practice_cas.sql), for the test
// mocks. Same semantics as the SQL, which tests/sql/patch-practice.mjs checks
// against real Postgres on cases the real client produced:
//   * top-level members in stored order, values as their exact stored text
//     (json_each on json: the substring, surrounding whitespace dropped);
//     keys decoded and re-encoded (to_json(key)::text ≡ JSON.stringify(key));
//   * set → that exact text; del → dropped; a key the row lacks → appended
//     in ops order;
//   * a (array) → elements in order (json_array_elements: exact substrings),
//     the first `trim` dropped, "id" compared as text the way elem->>'id'
//     reads it (strings decoded, other scalars as written, last duplicate key
//     wins, no id → never matches), del dropped, put replaced, ins placed right
//     after the kept element with that id (null: before the first kept one; an
//     id no kept element has: dropped), add appended;
//   * joined with ',' and ':' and no spaces;
//   * the same refusals as the SQL where the mock can see them: the patch shape
//     (v is the number 1 or the string "1"; trim a whole number), the 15,000,000
//     byte limits on the patch (as jsonb prints it) and on the rebuilt text, and a
//     rebuilt text jsonb would refuse (a \u0000 escape or an unpaired surrogate)
//     → 22023. (The mock gets the patch already parsed, so a 1.0 written in the
//     request text reads as 1 here; the client never writes one.)
// patchPortFactory has no outside references, so the mocks inject it into the
// page with page.evaluate(`window.__rsPatchPort = (${patchPortFactory})()`).
function patchPortFactory() {
  const WS = { 32: 1, 9: 1, 10: 1, 13: 1 };
  function ws(s, i) { while (i < s.length && WS[s.charCodeAt(i)]) i++; return i; }
  // End (exclusive) of the JSON value starting at s[i] (no leading whitespace).
  function end(s, i) {
    const c = s[i];
    if (c === '"') { i++; while (s[i] !== '"') { if (i >= s.length) throw new Error('unterminated string'); i += s[i] === '\\' ? 2 : 1; } return i + 1; }
    if (c === '{' || c === '[') {
      const close = c === '{' ? '}' : ']';
      i = ws(s, i + 1);
      if (s[i] === close) return i + 1;
      for (;;) {
        if (c === '{') { i = end(s, i); i = ws(s, i); if (s[i] !== ':') throw new Error('expected :'); i = ws(s, i + 1); }
        i = ws(s, end(s, i));
        if (s[i] === ',') { i = ws(s, i + 1); continue; }
        if (s[i] === close) return i + 1;
        throw new Error('bad ' + (c === '{' ? 'object' : 'array'));
      }
    }
    const st = i;
    while (i < s.length && !/[,\]}\s:]/.test(s[i])) i++;
    if (i === st) throw new Error('unexpected ' + JSON.stringify(c));
    return i;
  }
  // json_each: [{ key, text }] of an object's text, in order (duplicates kept).
  function members(s) {
    let i = ws(s, 0);
    if (s[i] !== '{') throw new Error('not an object');
    const out = [];
    i = ws(s, i + 1);
    if (s[i] === '}') { if (ws(s, i + 1) !== s.length) throw new Error('trailing'); return out; }
    for (;;) {
      const ke = end(s, i); const key = JSON.parse(s.slice(i, ke));
      i = ws(s, ke); if (s[i] !== ':') throw new Error('expected :');
      i = ws(s, i + 1);
      const ve = end(s, i);
      out.push({ key, text: s.slice(i, ve) });
      i = ws(s, ve);
      if (s[i] === ',') { i = ws(s, i + 1); continue; }
      if (s[i] === '}') { if (ws(s, i + 1) !== s.length) throw new Error('trailing'); return out; }
      throw new Error('bad object');
    }
  }
  // json_array_elements: the exact element texts, in order.
  function elements(s) {
    let i = ws(s, 0);
    if (s[i] !== '[') return null;
    const out = [];
    i = ws(s, i + 1);
    if (s[i] === ']') return out;
    for (;;) {
      const e = end(s, i);
      out.push(s.slice(i, e));
      i = ws(s, e);
      if (s[i] === ',') { i = ws(s, i + 1); continue; }
      if (s[i] === ']') return out;
      throw new Error('bad array');
    }
  }
  // elem->>'id' on json: null unless an object with an "id"; the last one wins.
  function idOf(el) {
    if (el[0] !== '{') return null;
    let id = null;
    for (const m of members(el)) {
      if (m.key !== 'id') continue;
      if (m.text === 'null') id = null;
      else if (m.text[0] === '"') id = JSON.parse(m.text);
      else id = m.text;
    }
    return id;
  }
  // The byte length of a value as jsonb::text prints it (", " and ": " separators).
  function jsonbBytes(v) {
    if (Array.isArray(v)) { let n = 2 + Math.max(0, v.length - 1) * 2; for (const x of v) n += jsonbBytes(x); return n; }
    if (v && typeof v === 'object') { const ks = Object.keys(v); let n = 2 + Math.max(0, ks.length - 1) * 2; for (const k of ks) n += utf8Bytes(JSON.stringify(k)) + 2 + jsonbBytes(v[k]); return n; }
    const t = JSON.stringify(v);
    return t === undefined ? 4 : utf8Bytes(t);
  }
  function utf8Bytes(t) { return typeof Buffer !== 'undefined' ? Buffer.byteLength(t, 'utf8') : new TextEncoder().encode(t).length; }
  // What jsonb refuses that JSON.parse accepts: a NUL character (\u0000) or an unpaired surrogate escape in any string.
  const BAD_STR = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  function jsonbRefuses(v) {
    if (typeof v === 'string') return BAD_STR.test(v);
    if (Array.isArray(v)) return v.some(jsonbRefuses);
    if (v && typeof v === 'object') return Object.keys(v).some(k => BAD_STR.test(k) || jsonbRefuses(v[k]));
    return false;
  }
  function validate(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || !(p.v === 1 || p.v === '1') || !Array.isArray(p.ops) || p.ops.length > 1000) return 'invalid practice patch';
    if (jsonbBytes(p) > 15000000) return 'invalid practice patch';
    const keys = new Set();
    let elems = 0;
    for (const op of p.ops) {
      if (!op || typeof op !== 'object' || Array.isArray(op) || typeof op.k !== 'string' || op.k.length < 1 || op.k.length > 256) return 'invalid practice patch';
      const n = ('set' in op) + ('del' in op) + ('a' in op);
      if (n !== 1) return 'invalid practice patch';
      if ('set' in op && typeof op.set !== 'string') return 'invalid practice patch';
      if ('del' in op && op.del !== true) return 'invalid practice patch';
      if ('a' in op) {
        const a = op.a;
        if (!a || typeof a !== 'object' || Array.isArray(a)) return 'invalid practice patch';
        if ('trim' in a && !(Number.isInteger(a.trim) && a.trim >= 0 && a.trim < 1e9)) return 'invalid practice patch';
        for (const f of ['put', 'del', 'ins', 'add']) if (f in a && !Array.isArray(a[f])) return 'invalid practice patch';
        if ((a.put || []).some(x => !Array.isArray(x) || x.length !== 2 || typeof x[0] !== 'string' || typeof x[1] !== 'string')) return 'invalid practice patch';
        if ((a.ins || []).some(x => !Array.isArray(x) || x.length !== 2 || !(typeof x[0] === 'string' || x[0] === null) || typeof x[1] !== 'string')) return 'invalid practice patch';
        if ((a.del || []).some(x => typeof x !== 'string') || (a.add || []).some(x => typeof x !== 'string')) return 'invalid practice patch';
        elems += (a.put || []).length + (a.del || []).length + (a.ins || []).length + (a.add || []).length;
      }
      if (keys.has(op.k)) return 'invalid practice patch';
      keys.add(op.k);
    }
    if (elems > 500000) return 'invalid practice patch';
    return null;
  }
  // { text } — or { mismatch: true } where the SQL returns {ok:false, mismatch:true} before the checksum.
  function rebuild(stored, patch) {
    let mem;
    try { mem = members(stored); } catch (_) { return { mismatch: true }; }
    const opmap = new Map(patch.ops.map(o => [o.k, o]));
    const seen = new Set(), pieces = [];
    for (const m of mem) {
      seen.add(m.key);
      const op = opmap.get(m.key);
      let piece;
      if (!op) piece = m.text;
      else if ('del' in op) continue;
      else if ('set' in op) piece = op.set;
      else {
        const els = elements(m.text);
        if (!els) return { mismatch: true };
        const a = op.a, trim = a.trim || 0;
        const put = new Map((a.put || []).map(x => [x[0], x[1]]));
        const del = new Set(a.del || []);
        const after = new Map(), out = [];
        for (const [aid, t] of a.ins || []) {
          if (aid === null) out.push(t);
          else { if (!after.has(aid)) after.set(aid, []); after.get(aid).push(t); }
        }
        const plain = !(a.put || []).length && !(a.del || []).length && !(a.ins || []).length;   // the SQL reads no id then
        els.forEach((el, i) => {
          if (i + 1 <= trim) return;
          if (plain) { out.push(el); return; }
          const id = idOf(el);
          if (id !== null && del.has(id)) return;
          out.push(id !== null && put.has(id) ? put.get(id) : el);
          if (id !== null && after.has(id)) for (const t of after.get(id)) out.push(t);
        });
        for (const x of a.add || []) out.push(x);
        piece = '[' + out.join(',') + ']';
      }
      pieces.push(JSON.stringify(m.key) + ':' + piece);
    }
    for (const op of patch.ops) if ('set' in op && !seen.has(op.k)) pieces.push(JSON.stringify(op.k) + ':' + op.set);
    return { text: '{' + pieces.join(',') + '}' };
  }
  async function sha256(text) {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
      return Array.from(b, x => (x < 16 ? '0' : '') + x.toString(16)).join('');
    }
    return require('crypto').createHash('sha256').update(text, 'utf8').digest('hex');
  }
  // The whole function after validation and auth: row = { data, saved_at } or null;
  // sameStamp(a, b) is the mock's own compare-and-swap test.
  async function apply(row, args, sameStamp) {
    const bad = validate(args.p_patch);
    if (bad || !/^[0-9a-f]{64}$/.test(String(args.p_expected_sha256 || ''))) return { error: { code: '22023', message: bad || 'invalid practice patch checksum' } };
    if (!row) return { data: { ok: false, missing: true } };
    if (!sameStamp(row.saved_at, args.p_expected_saved_at)) return { data: { ok: false, conflict: true, current_saved_at: row.saved_at } };
    const r = rebuild(row.data, args.p_patch);
    if (r.mismatch) return { data: { ok: false, mismatch: true } };
    if (utf8Bytes(r.text) > 15000000) return { error: { code: '22023', message: 'invalid practice payload size' } };
    if ((await sha256(r.text)) !== args.p_expected_sha256) return { data: { ok: false, mismatch: true } };
    let o;
    try { o = JSON.parse(r.text); } catch (_) { return { error: { code: '22023', message: 'practice payload must be valid JSON' } }; }
    if (jsonbRefuses(o)) return { error: { code: '22023', message: 'practice payload must be valid JSON' } };
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { error: { code: '22023', message: 'practice payload must be a JSON object' } };
    return { text: r.text };
  }
  return { members, elements, idOf, validate, rebuild, sha256, apply, jsonbRefuses };
}

const PATCH_PORT_SRC = `window.__rsPatchPort = (${patchPortFactory.toString()})();`;
async function installPatchPort(page) { await page.evaluate(PATCH_PORT_SRC); }
// What PostgREST answers while the function is not deployed.
const PATCH_MISSING = {
  data: null,
  status: 404,
  statusText: 'Not Found',
  error: {
    code: 'PGRST202',
    details: 'Searched for the function public.rs_patch_practice_cas with parameters p_expected_saved_at, p_expected_sha256, p_patch, p_practice or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.',
    hint: 'Perhaps you meant to call the function public.rs_save_practice_cas',
    message: 'Could not find the function public.rs_patch_practice_cas(p_expected_saved_at, p_expected_sha256, p_patch, p_practice) in the schema cache',
  },
};

module.exports = { patchPortFactory, PATCH_PORT_SRC, installPatchPort, PATCH_MISSING };
