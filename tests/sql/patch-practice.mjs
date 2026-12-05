// rs_patch_practice_cas against real Postgres (PGlite: Postgres compiled to WASM).
//
//   PGLITE_DIR=/path/to/dir-with-node_modules/@electric-sql/pglite \
//   [RS_PATCH_CASES=cases.jsonl] [RS_LIVE_DB_REF=LIVE-DB-REFERENCE.sql] \
//   node tests/sql/patch-practice.mjs
//
// Skips (exit 0, with a message) when PGlite cannot be loaded — it is not a
// dependency of this repo. Nothing here talks to any network or real database.
//
// What it checks, on the REAL migration file
// (supabase/migrations/20261205000000_rs_patch_practice_cas.sql), with auth.jwt()
// stubbed from a session setting and the live helper functions, table, trigger
// and rs_save_practice_cas recreated from the live definitions:
//   1. every case is rebuilt byte-for-byte and its sha256 matches — the cases
//      dumped by tests/e2e/patch-save.spec.js from the REAL client (RS_PATCH_CASES:
//      a 3 MB state, random edit sequences) plus built-in ones;
//   2. auth refusals (anon has no EXECUTE; wrong practice, aal1, plain users are
//      refused; same-practice admin, superuser and service_role pass);
//   3. compare-and-swap conflicts (shape and nothing written);
//   4. a checksum mismatch writes nothing;
//   5. the trigger stamps saved_at from the new JSON savedAt;
//   6. a row stored as jsonb text (the self-service RPCs' format) → mismatch;
//   7. a missing row → {ok:false, missing:true}; malformed patches → 22023;
//   8. records put back in place (ins after a surviving id, or at the start);
//   9. a save that lands between the function's read and its row lock → the
//      conflict, nothing written (a test-only copy runs that save in between);
//  10. an account that may not save is refused before the per-op checks;
//  11. the e2e mocks' JS port (tests/e2e/patch-port.js) rebuilds and refuses
//      exactly as the SQL does (edge cases + a seeded differential fuzz);
//  12. grants under Supabase's default privileges (which grant EXECUTE on every
//      new function in public to anon): anon has no EXECUTE.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = process.env.RS_REPO_DIR || path.resolve(here, '../..');

async function loadPGlite() {
  const dir = process.env.PGLITE_DIR;
  if (dir) {
    const entry = path.join(dir, 'node_modules/@electric-sql/pglite/dist/index.js');
    return (await import(pathToFileURL(entry).href)).PGlite;
  }
  try { return (await import('@electric-sql/pglite')).PGlite; } catch (_) { return null; }
}
const PGlite = await loadPGlite();
if (!PGlite) {
  console.log('SKIP tests/sql/patch-practice.mjs: set PGLITE_DIR to a folder whose node_modules has @electric-sql/pglite');
  process.exit(0);
}

// ── The live definitions (copied from the read-only LIVE-DB-REFERENCE.sql pulled
// 2026-12-04). RS_LIVE_DB_REF, when given, is loaded instead.
const LIVE_HELPERS = `
CREATE OR REPLACE FUNCTION public.radscheduler_admin_aal2()
 RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'superuser', false)
     and coalesce(((select auth.jwt()) ->> 'aal') = 'aal2', false);
$function$;

CREATE OR REPLACE FUNCTION public.radscheduler_admin_same_practice(target_practice_id text)
 RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin','superuser'), false)
     and coalesce(((select auth.jwt()) ->> 'aal') = 'aal2', false)
     and target_practice_id = ((select auth.jwt()) -> 'app_metadata' ->> 'practiceId');
$function$;

CREATE OR REPLACE FUNCTION public.radscheduler_stamp_saved_at()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
begin
  begin
    new.saved_at := coalesce(nullif(new.data::json->>'savedAt','')::timestamptz, now());
  exception when others then
    new.saved_at := now();
  end;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rs_save_practice_cas(p_practice text, p_data text, p_expected_saved_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  current_stamp timestamptz;
  saved_stamp timestamptz;
  row_exists boolean := false;
  service_call boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
  parsed jsonb;
begin
  if p_practice is null or length(p_practice) < 1 or length(p_practice) > 160 then
    raise exception 'invalid practice id' using errcode = '22023';
  end if;
  if p_data is null or octet_length(p_data) > 15000000 then
    raise exception 'invalid practice payload size' using errcode = '22023';
  end if;
  begin
    parsed := p_data::jsonb;
  exception when others then
    raise exception 'practice payload must be valid JSON' using errcode = '22023';
  end;
  if jsonb_typeof(parsed) <> 'object' then
    raise exception 'practice payload must be a JSON object' using errcode = '22023';
  end if;
  if not service_call
     and not coalesce(radscheduler_admin_aal2(), false)
     and not coalesce(radscheduler_admin_same_practice(p_practice), false) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select saved_at, true into current_stamp, row_exists
    from public.radscheduler
   where id = p_practice
   for update;

  if row_exists then
    if current_stamp is distinct from p_expected_saved_at then
      return jsonb_build_object('ok', false, 'conflict', true, 'current_saved_at', current_stamp);
    end if;
    update public.radscheduler
       set data = p_data
     where id = p_practice
       and saved_at is not distinct from p_expected_saved_at
     returning saved_at into saved_stamp;
  else
    if p_expected_saved_at is not null then
      return jsonb_build_object('ok', false, 'conflict', true, 'current_saved_at', null);
    end if;
    insert into public.radscheduler(id, data)
      values (p_practice, p_data)
      returning saved_at into saved_stamp;
  end if;

  return jsonb_build_object('ok', true, 'saved_at', saved_stamp);
end;
$function$;
`;

const SETUP = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create function auth.jwt() returns jsonb language sql stable
  as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.jwt() to public;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase's default privileges: every new function in public is executable by
-- anon, authenticated and service_role unless a migration revokes it.
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create table public.radscheduler (id text not null primary key, data text, saved_at timestamptz);
alter table public.radscheduler enable row level security;
`;

const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
let failures = 0, passes = 0;
const check = (label, cond, detail) => {
  if (cond) { passes++; return; }
  failures++;
  console.log('FAIL', label, detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400));
};

const db = new PGlite();
await db.exec(SETUP);
const refPath = process.env.RS_LIVE_DB_REF;
await db.exec(refPath ? fs.readFileSync(refPath, 'utf8') : LIVE_HELPERS);
await db.exec(`CREATE TRIGGER trg_radscheduler_saved_at BEFORE INSERT OR UPDATE ON public.radscheduler FOR EACH ROW EXECUTE FUNCTION radscheduler_stamp_saved_at();`);
await db.exec(`revoke all on function public.rs_save_practice_cas(text, text, timestamptz) from public, anon;
grant execute on function public.rs_save_practice_cas(text, text, timestamptz) to authenticated, service_role;`);
const migration = fs.readFileSync(path.join(repo, 'supabase/migrations/20261205000000_rs_patch_practice_cas.sql'), 'utf8');
await db.exec(migration);

const ADMIN = { role: 'authenticated', aal: 'aal2', app_metadata: { role: 'admin', practiceId: 'p1' } };
async function asClaims(claims, role, fn) {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims || {})]);
  if (role) await db.exec(`set role ${role}`);
  try { return await fn(); } finally { if (role) await db.exec('reset role'); }
}
async function seed(id, text) {
  await db.query('delete from public.radscheduler where id = $1', [id]);
  await db.query('insert into public.radscheduler(id, data) values ($1, $2)', [id, text]);
  return (await db.query(`select data, saved_at::text as st, saved_at from public.radscheduler where id = $1`, [id])).rows[0];
}
const row = async id => (await db.query(`select data, saved_at::text as st, (extract(epoch from saved_at) * 1000)::float8 as ms from public.radscheduler where id = $1`, [id])).rows[0] || null;
async function patch(id, p, expected, shaHex, claims = ADMIN, role = 'authenticated') {
  return asClaims(claims, role, async () => {
    try {
      const r = await db.query('select public.rs_patch_practice_cas($1, $2::jsonb, $3::timestamptz, $4) as r', [id, JSON.stringify(p), expected, shaHex]);
      return { data: r.rows[0].r };
    } catch (e) { return { error: { code: e.code, message: e.message } }; }
  });
}

// ── 1. Byte-identity: dumped cases from the real client, then built-in ones ──
let caseCount = 0, caseBytes = 0;
async function runCase(c, label) {
  caseCount++;
  const r0 = await seed('p1', c.stored);
  const res = await patch('p1', c.patch, r0.st, c.sha);
  if (c.expect === 'mismatch') {
    check(`${label}: mismatch`, res.data && res.data.ok === false && res.data.mismatch === true, res);
    const r1 = await row('p1');
    check(`${label}: mismatch wrote nothing`, r1.data === c.stored && r1.st === r0.st);
    return;
  }
  check(`${label}: ok`, res.data && res.data.ok === true, res);
  const r1 = await row('p1');
  caseBytes += r1 ? r1.data.length : 0;
  check(`${label}: byte-identical`, r1 && r1.data === c.expected, r1 && firstDiff(r1.data, c.expected));
  check(`${label}: sha matches`, r1 && sha(r1.data) === c.sha);
  if (res.data && res.data.ok) {
    let savedAt = null; try { savedAt = JSON.parse(c.expected).savedAt; } catch (_) {}
    if (savedAt) check(`${label}: trigger stamped saved_at`, new Date(res.data.saved_at).getTime() === new Date(savedAt).getTime(), [res.data.saved_at, savedAt]);
  }
}
function firstDiff(a, b) {
  if (a == null || b == null) return `missing (${a == null}, ${b == null})`;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return `lengths ${a.length}/${b.length}, first difference at ${i}: …${JSON.stringify(a.slice(Math.max(0, i - 40), i + 40))} vs …${JSON.stringify(b.slice(Math.max(0, i - 40), i + 40))}`;
}

if (process.env.RS_PATCH_CASES) {
  const lines = fs.readFileSync(process.env.RS_PATCH_CASES, 'utf8').split('\n').filter(Boolean);
  let n = 0;
  for (const line of lines) { await runCase(JSON.parse(line), `client case ${++n}`); }
  console.log(`client cases: ${n} (from ${process.env.RS_PATCH_CASES})`);
} else {
  console.log('client cases: none (set RS_PATCH_CASES to the file tests/e2e/patch-save.spec.js writes with RS_PATCH_CASES_OUT)');
}

// Built-in cases: a reference patch builder (plain JSON.stringify semantics),
// exercising every op kind, odd characters and keys, and the edges of trim.
function builtinPatch(oldObj, newObj) {
  const ops = [];
  const oldKeys = Object.keys(oldObj), newKeys = Object.keys(newObj);
  for (const k of newKeys) {
    const nv = newObj[k], ov = oldObj[k];
    if (!(k in oldObj)) { ops.push({ k, set: JSON.stringify(nv) }); continue; }
    if (JSON.stringify(nv) === JSON.stringify(ov)) continue;
    if (Array.isArray(nv) && Array.isArray(ov) && nv.every(r => r && typeof r === 'object' && 'id' in r) && ov.every(r => r && typeof r === 'object' && 'id' in r)) {
      const om = new Map(ov.map(r => [String(r.id), JSON.stringify(r)]));
      const nm = new Set(nv.map(r => String(r.id)));
      const put = [], add = [], del = [];
      for (const r of nv) { const t = JSON.stringify(r), id = String(r.id); if (!om.has(id)) add.push(t); else if (om.get(id) !== t) put.push([id, t]); }
      for (const r of ov) if (!nm.has(String(r.id))) del.push(String(r.id));
      ops.push({ k, a: { put, del, add } });
    } else ops.push({ k, set: JSON.stringify(nv) });
  }
  for (const k of oldKeys) if (!(k in newObj)) ops.push({ k, del: true });
  return { v: 1, ops };
}
{
  const base = {
    physicians: [{ id: 1, last: 'Ölçer', notes: 'line\nbreak "quoted" \\ back\u0001' }, { id: 'p-2', last: 'Lee 😀' }],
    drShifts: Array.from({ length: 50 }, (_, i) => ({ id: 1000 + i, date: '2027-01-' + String(1 + i % 28).padStart(2, '0'), shift: '1st', notes: i % 7 ? '' : 'x y' })),
    auditLog: Array.from({ length: 10 }, (_, i) => ({ ts: 't' + i, action: 'a' + i })),
    lockedMonths: ['2027-01'],
    cfg: { a: 1, nested: { b: [1, 2, { c: null }] } },
    'weird "key"\n': 3,
    nextId: 100,
    savedAt: '2026-12-05T10:00:00.000Z',
  };
  const oldText = JSON.stringify(base);
  const variants = [
    ['one record edit', d => { d.drShifts[7].notes = 'edited'; d.savedAt = '2026-12-05T10:00:01.000Z'; }],
    ['add + delete', d => { d.drShifts.splice(3, 2); d.drShifts.push({ id: 5000, date: '2027-02-01', shift: 'Home' }); d.savedAt = '2026-12-05T10:00:02.000Z'; }],
    ['new and removed keys', d => { delete d.lockedMonths; d.brandNew = { x: 'ü' }; d.savedAt = '2026-12-05T10:00:03.000Z'; }],
    ['odd key edit', d => { d['weird "key"\n'] = 4; d.physicians[1].last = 'Lee 😀😀'; d.savedAt = '2026-12-05T10:00:04.000Z'; }],
    ['empty arrays', d => { d.drShifts = []; d.physicians = []; d.savedAt = '2026-12-05T10:00:05.000Z'; }],
  ];
  for (const [label, edit] of variants) {
    const next = JSON.parse(oldText); edit(next);
    const expected = JSON.stringify(next);
    await runCase({ stored: oldText, patch: builtinPatch(base, next), expected, sha: sha(expected) }, `builtin ${label}`);
  }
  // trim (the audit log: oldest entries shifted off, new ones appended)
  {
    const next = JSON.parse(oldText);
    next.auditLog.splice(0, 3); next.auditLog.push({ ts: 'n1', action: 'new' }, { ts: 'n2', action: 'new2' });
    next.savedAt = '2026-12-05T10:00:06.000Z';
    const expected = JSON.stringify(next);
    const p = { v: 1, ops: [{ k: 'auditLog', a: { trim: 3, add: next.auditLog.slice(-2).map(r => JSON.stringify(r)) } }, { k: 'savedAt', set: JSON.stringify(next.savedAt) }] };
    await runCase({ stored: oldText, patch: p, expected, sha: sha(expected) }, 'builtin trim');
    const all = JSON.parse(oldText); all.auditLog = [{ ts: 'z' }]; all.savedAt = '2026-12-05T10:00:07.000Z';
    const exp2 = JSON.stringify(all);
    await runCase({ stored: oldText, patch: { v: 1, ops: [{ k: 'auditLog', a: { trim: 999, add: ['{"ts":"z"}'] } }, { k: 'savedAt', set: '"2026-12-05T10:00:07.000Z"' }] }, expected: exp2, sha: sha(exp2) }, 'builtin trim past the end');
  }
  // 6. a row stored as jsonb text (what v_blob::text writes): same content, other bytes → mismatch
  {
    const jsonbText = (await db.query('select $1::jsonb::text as t', [oldText])).rows[0].t;
    check('jsonb text differs from JSON.stringify text', jsonbText !== oldText);
    const next = JSON.parse(oldText); next.drShifts[7].notes = 'edited'; next.savedAt = '2026-12-05T10:01:00.000Z';
    const expected = JSON.stringify(next);
    await runCase({ stored: jsonbText, patch: builtinPatch(base, next), expected, sha: sha(expected), expect: 'mismatch' }, 'builtin jsonb-format row');
    // …and the full save that follows heals it (the client's text, byte for byte)
    const r0 = await row('p1');
    const full = await asClaims(ADMIN, 'authenticated', async () => (await db.query('select public.rs_save_practice_cas($1, $2, $3::timestamptz) as r', ['p1', expected, r0.st])).rows[0].r);
    check('full save after the mismatch', full && full.ok === true, full);
    check('healed row is the client text', (await row('p1')).data === expected);
  }
}

// ── 2–7. Auth, CAS, mismatch, trigger, missing row, malformed patches ──
{
  const text0 = JSON.stringify({ drShifts: [{ id: 1, n: 'a' }, { id: 2, n: 'b' }], savedAt: '2026-12-05T11:00:00.000Z' });
  const next = { drShifts: [{ id: 1, n: 'a' }, { id: 2, n: 'B' }], savedAt: '2026-12-05T11:00:05.123Z' };
  const text1 = JSON.stringify(next);
  const p = { v: 1, ops: [{ k: 'drShifts', a: { put: [['2', '{"id":2,"n":"B"}']] } }, { k: 'savedAt', set: '"2026-12-05T11:00:05.123Z"' }] };
  const fresh = async () => seed('p1', text0);

  // auth
  let r0 = await fresh();
  let res = await patch('p1', p, r0.st, sha(text1), ADMIN, 'anon');
  check('anon: no EXECUTE', res.error && res.error.code === '42501' && /permission denied/.test(res.error.message), res);
  res = await patch('p1', p, r0.st, sha(text1), { role: 'authenticated', aal: 'aal2', app_metadata: { role: 'admin', practiceId: 'other' } });
  check('admin of another practice: not authorized', res.error && res.error.code === '42501' && /not authorized/.test(res.error.message), res);
  res = await patch('p1', p, r0.st, sha(text1), { role: 'authenticated', aal: 'aal1', app_metadata: { role: 'admin', practiceId: 'p1' } });
  check('admin without MFA (aal1): not authorized', res.error && res.error.code === '42501', res);
  res = await patch('p1', p, r0.st, sha(text1), { role: 'authenticated', aal: 'aal2', app_metadata: { role: 'physician', practiceId: 'p1' } });
  check('non-admin user: not authorized', res.error && res.error.code === '42501', res);
  res = await patch('p1', p, r0.st, sha(text1), { role: 'authenticated', aal: 'aal2' });
  check('no app_metadata: not authorized', res.error && res.error.code === '42501', res);
  check('refusals wrote nothing', (await row('p1')).data === text0);
  res = await patch('p1', p, r0.st, sha(text1), { role: 'authenticated', aal: 'aal2', app_metadata: { role: 'superuser' } });
  check('superuser (aal2) passes', res.data && res.data.ok === true, res);
  r0 = await fresh();
  res = await patch('p1', p, r0.st, sha(text1), { role: 'service_role' }, 'service_role');
  check('service_role passes', res.data && res.data.ok === true, res);
  r0 = await fresh();
  res = await patch('p1', p, r0.st, sha(text1));
  check('same-practice admin passes', res.data && res.data.ok === true, res);
  const r1 = await row('p1');
  check('stored text is the client text', r1.data === text1);
  // 5. trigger stamps saved_at from the JSON savedAt (the function returns it)
  check('trigger stamped saved_at', Math.round(r1.ms) === Date.parse('2026-12-05T11:00:05.123Z'), r1.st);
  check('returned saved_at is the column', new Date(res.data.saved_at).getTime() === Date.parse('2026-12-05T11:00:05.123Z'), res.data);

  // 3. CAS conflict: stale expectation → conflict shape, nothing written
  res = await patch('p1', p, r0.st, sha(text1));
  check('stale expectation: conflict', res.data && res.data.ok === false && res.data.conflict === true && new Date(res.data.current_saved_at).getTime() === Date.parse('2026-12-05T11:00:05.123Z'), res);
  res = await patch('p1', p, null, sha(text1));
  check('null expectation on an existing row: conflict', res.data && res.data.conflict === true, res);
  check('conflicts wrote nothing', (await row('p1')).data === text1);
  // conflict is decided before the checksum (a stale tab sees the conflict banner, not a full save)
  res = await patch('p1', p, r0.st, '0'.repeat(64));
  check('stale + wrong checksum: conflict first', res.data && res.data.conflict === true, res);

  // 4. mismatch writes nothing
  r0 = await fresh();
  res = await patch('p1', p, r0.st, sha(text1 + ' '));
  check('wrong checksum: mismatch', res.data && res.data.ok === false && res.data.mismatch === true, res);
  const rm = await row('p1');
  check('mismatch wrote nothing (data)', rm.data === text0);
  check('mismatch wrote nothing (saved_at)', rm.st === r0.st);
  // an array op on a member that is not an array → mismatch, nothing written
  res = await patch('p1', { v: 1, ops: [{ k: 'savedAt', a: { add: ['1'] } }] }, r0.st, sha(text1));
  check('array op on a non-array: mismatch', res.data && res.data.mismatch === true, res);
  // a stored row that is not JSON → mismatch
  await db.query(`update public.radscheduler set data = 'not json' where id = 'p1'`);
  const rb = await row('p1');
  res = await patch('p1', p, rb.st, sha(text1));
  check('stored text not JSON: mismatch', res.data && res.data.mismatch === true, res);

  // 7. missing row
  res = await patch('nope', p, null, sha(text1), { role: 'authenticated', aal: 'aal2', app_metadata: { role: 'admin', practiceId: 'nope' } });
  check('missing row: missing', res.data && res.data.ok === false && res.data.missing === true, res);
  check('missing row: nothing inserted', (await row('nope')) === null);

  // malformed patches → 22023, nothing written
  r0 = await fresh();
  const bad = [
    ['not an object', [1, 2]],
    ['no version', { ops: [] }],
    ['ops not an array', { v: 1, ops: {} }],
    ['op without key', { v: 1, ops: [{ set: '1' }] }],
    ['op with two actions', { v: 1, ops: [{ k: 'a', set: '1', del: true }] }],
    ['set not a string', { v: 1, ops: [{ k: 'a', set: 1 }] }],
    ['del not true', { v: 1, ops: [{ k: 'a', del: false }] }],
    ['put pair malformed', { v: 1, ops: [{ k: 'drShifts', a: { put: [['1']] } }] }],
    ['put not array', { v: 1, ops: [{ k: 'drShifts', a: { put: [{}] } }] }],
    ['add not strings', { v: 1, ops: [{ k: 'drShifts', a: { add: [{ id: 1 }] } }] }],
    ['negative trim', { v: 1, ops: [{ k: 'drShifts', a: { trim: -1 } }] }],
    ['duplicate keys', { v: 1, ops: [{ k: 'a', set: '1' }, { k: 'a', del: true }] }],
    ['empty key', { v: 1, ops: [{ k: '', set: '1' }] }],
    ['too many ops', { v: 1, ops: Array.from({ length: 1001 }, (_, i) => ({ k: 'k' + i, set: '1' })) }],
  ];
  for (const [label, bp] of bad) {
    res = await patch('p1', bp, r0.st, sha(text1));
    check(`malformed (${label}): 22023`, res.error && res.error.code === '22023', res);
  }
  res = await patch('p1', p, r0.st, 'XYZ');
  check('malformed checksum: 22023', res.error && res.error.code === '22023', res);
  res = await patch('', p, r0.st, sha(text1));
  check('empty practice id: 22023', res.error && res.error.code === '22023', res);
  check('malformed patches wrote nothing', (await row('p1')).data === text0);
  // a patch whose result is not valid JSON but whose checksum matches → refused, nothing written
  const brokenText = '{"drShifts":[{"id":1,"n":"a"},{"id":2,"n":"B"}],"savedAt":nope}';
  res = await patch('p1', { v: 1, ops: [{ k: 'drShifts', a: { put: [['2', '{"id":2,"n":"B"}']] } }, { k: 'savedAt', set: 'nope' }] }, r0.st, sha(brokenText));
  check('result not JSON: 22023', res.error && res.error.code === '22023', res);
  check('result not JSON wrote nothing', (await row('p1')).data === text0);
}

// ── 8. Records put back in place (ins) ──
{
  const recs = n => Array.from({ length: n }, (_, i) => ({ id: 10 + i, n: 'r' + i }));
  const mk = arr => ({ drShifts: arr, x: 1, savedAt: '2026-12-05T12:00:00.000Z' });
  const t = o => JSON.stringify(o);
  const all = recs(8);
  const insCase = async (label, oldArr, newArr, a, expect) => {
    const stored = t(mk(oldArr)), next = mk(newArr); next.savedAt = '2026-12-05T12:00:01.000Z';
    const expected = t(next);
    await runCase({ stored, patch: { v: 1, ops: [{ k: 'drShifts', a }, { k: 'savedAt', set: '"2026-12-05T12:00:01.000Z"' }] }, expected, sha: sha(expected), expect }, `ins ${label}`);
  };
  // Undo of a delete: the record goes back after its old neighbour.
  await insCase('undo of a delete', all.filter((_, i) => i !== 3), all, { ins: [['12', t(all[3])]] });
  // At the start (null anchor), several after one anchor in order, together with put and del and add.
  const after = [all[7], all[0], { id: 'n1', n: 'x' }, { id: 'n2', n: 'y' }, all[1], all[2], { id: 13, n: 'changed' }, all[5], all[6], { id: 'end', n: 'z' }];
  after.splice(0, 1);   // all[7] removed from its old place …
  after.unshift({ id: 'first' });   // … and a new first record
  await insCase('start, several after one id, with put/del/add',
    all, after.filter(r => r.id !== 17),
    { put: [['13', t({ id: 13, n: 'changed' })]], del: ['14', '17'], ins: [[null, t({ id: 'first' })], ['10', t({ id: 'n1', n: 'x' })], ['10', t({ id: 'n2', n: 'y' })]], add: [t({ id: 'end', n: 'z' })] });
  // An anchor no kept element has (deleted in the same op, or unknown) drops the record → mismatch, nothing written.
  await insCase('anchor deleted in the same op', all, [all[0], all[1], { id: 'q' }, ...all.slice(3)].filter(r => r.id !== 12), { del: ['12'], ins: [['12', t({ id: 'q' })]] }, 'mismatch');
  await insCase('unknown anchor', all, [all[0], { id: 'q' }, ...all.slice(1)], { ins: [['nope', t({ id: 'q' })]] }, 'mismatch');
  // ids compared as text: a number id 10 anchors as "10"; a string id "10" would too.
  await insCase('number id anchors as text', [{ id: 10 }, { id: 11 }], [{ id: 10 }, { id: 'm' }, { id: 11 }], { ins: [['10', t({ id: 'm' })]] });
  // Malformed ins → 22023
  const r0 = await seed('p1', t(mk(all)));
  for (const [label, a] of [['not a pair', { ins: [['10']] }], ['anchor a number', { ins: [[10, '{}']] }], ['text not a string', { ins: [['10', {}]] }], ['ins not an array', { ins: {} }]]) {
    const res = await patch('p1', { v: 1, ops: [{ k: 'drShifts', a }] }, r0.st, sha('x'));
    check(`malformed ins (${label}): 22023`, res.error && res.error.code === '22023', res);
  }
}

// ── 9. A save between the function's read and its row lock → conflict, nothing of the patch written ──
{
  const mig = fs.readFileSync(path.join(repo, 'supabase/migrations/20261205000000_rs_patch_practice_cas.sql'), 'utf8');
  const hook = '  -- ── Row lock + compare-and-swap again';
  let race = mig.replace(/public\.rs_patch_practice_cas/g, 'public.rs_patch_race');
  check('race copy: hook point found', race.includes(hook));
  race = race.replace(hook, `  update public.radscheduler set data = '{"other":"device","savedAt":"2026-12-05T13:00:09.000Z"}' where id = p_practice;\n` + hook);
  await db.exec(race);
  const text0 = JSON.stringify({ drShifts: [{ id: 1, n: 'a' }], savedAt: '2026-12-05T13:00:00.000Z' });
  const text1 = JSON.stringify({ drShifts: [{ id: 1, n: 'b' }], savedAt: '2026-12-05T13:00:01.000Z' });
  const r0 = await seed('p1', text0);
  const res = await asClaims(ADMIN, 'authenticated', async () => (await db.query('select public.rs_patch_race($1, $2::jsonb, $3::timestamptz, $4) as r',
    ['p1', JSON.stringify({ v: 1, ops: [{ k: 'drShifts', a: { put: [['1', '{"id":1,"n":"b"}']] } }, { k: 'savedAt', set: '"2026-12-05T13:00:01.000Z"' }] }), r0.st, sha(text1)])).rows[0].r);
  check('save landed before the lock: conflict with its saved_at', res && res.ok === false && res.conflict === true && new Date(res.current_saved_at).getTime() === Date.parse('2026-12-05T13:00:09.000Z'), res);
  check('save landed before the lock: the patch wrote nothing', (await row('p1')).data === '{"other":"device","savedAt":"2026-12-05T13:00:09.000Z"}');
  await db.exec('drop function public.rs_patch_race(text, jsonb, timestamptz, text)');
}

// ── 10. Authorization comes before the per-op checks ──
{
  const r0 = await seed('p1', JSON.stringify({ a: 1, savedAt: '2026-12-05T14:00:00.000Z' }));
  const physician = { role: 'authenticated', aal: 'aal2', app_metadata: { role: 'physician', practiceId: 'p1' } };
  let res = await patch('p1', { v: 1, ops: [{ k: '', set: 1 }, { k: '', del: false }] }, r0.st, sha('x'), physician);
  check('non-admin with a malformed patch: 42501 (refused before the per-op checks)', res.error && res.error.code === '42501', res);
  res = await patch('p1', { v: 2, ops: 'x' }, r0.st, sha('x'), physician);
  check('non-admin with a bad version: 42501', res.error && res.error.code === '42501', res);
  res = await patch('p1', { v: 1, ops: [] }, r0.st, 'not-a-sha', physician);
  check('anyone with a malformed checksum: 22023 (a cheap check before authorization)', res.error && res.error.code === '22023', res);
}

// ── 11. The e2e mocks' JS port rebuilds and refuses exactly as the SQL does ──
{
  const port = createRequire(import.meta.url)(path.join(repo, 'tests/e2e/patch-port.js')).patchPortFactory();
  // A test-only copy of the function that returns the rebuilt text instead of checking the sha and writing.
  const mig = fs.readFileSync(path.join(repo, 'supabase/migrations/20261205000000_rs_patch_practice_cas.sql'), 'utf8');
  const dbg = mig.replace(/public\.rs_patch_practice_cas/g, 'public.rs_patch_text')
    .replace(/  if octet_length\(v_new\) > 15000000 then[\s\S]*?return jsonb_build_object\('ok', true, 'saved_at', v_saved\);/, "  return jsonb_build_object('text', v_new);");
  check('debug copy: rewrite applied', dbg.includes("'text', v_new"));
  await db.exec(dbg);
  const sqlRebuild = async (stored, p) => {
    const r0 = await seed('p1', stored);
    return asClaims(ADMIN, 'authenticated', async () => {
      try { const r = (await db.query('select public.rs_patch_text($1, $2::jsonb, $3::timestamptz, $4) as r', ['p1', JSON.stringify(p), r0.st, '0'.repeat(64)])).rows[0].r; return r.text != null ? r.text : (r.mismatch ? 'MISMATCH' : JSON.stringify(r)); }
      catch (e) { return 'ERR ' + e.code; }
    });
  };
  const portRebuild = (stored, p) => { const v = port.validate(p); if (v) return 'ERR 22023'; const r = port.rebuild(stored, p); return r.mismatch ? 'MISMATCH' : r.text; };
  // Refusals at the end: compare the whole function (port.apply vs the real one) on texts jsonb refuses or that are too big.
  const base = JSON.stringify({ n: 'a', savedAt: '2026-12-05T00:00:00.000Z' });
  for (const [label, p, expected] of [
    ['a NUL character in the result', { v: 1, ops: [{ k: 'n', set: JSON.stringify('x\u0000') }] }, JSON.stringify({ n: 'x\u0000', savedAt: '2026-12-05T00:00:00.000Z' })],
    ['an unpaired surrogate in the result', { v: 1, ops: [{ k: 'n', set: JSON.stringify('x\uD83D') }] }, JSON.stringify({ n: 'x\uD83D', savedAt: '2026-12-05T00:00:00.000Z' })],
    ['a paired surrogate (an emoji) in the result', { v: 1, ops: [{ k: 'n', set: JSON.stringify('x😀') }] }, JSON.stringify({ n: 'x😀', savedAt: '2026-12-05T00:00:00.000Z' })],
    ['v as the string "1"', { v: '1', ops: [{ k: 'n', set: '"b"' }] }, JSON.stringify({ n: 'b', savedAt: '2026-12-05T00:00:00.000Z' })],
    ['v as [1]', { v: [1], ops: [] }, base],
    ['a result over 15,000,000 bytes', { v: 1, ops: [{ k: 'n', set: JSON.stringify('é'.repeat(3750000)) }, { k: 'm', set: JSON.stringify('é'.repeat(3750001)) }] }, null],
  ]) {
    const r0 = await seed('p1', base);
    const exp = expected || JSON.stringify({ n: 'é'.repeat(3750000), savedAt: '2026-12-05T00:00:00.000Z', m: 'é'.repeat(3750001) });
    const q = await patch('p1', p, r0.st, sha(exp));
    const j = await port.apply({ data: base, saved_at: r0.st }, { p_patch: p, p_expected_saved_at: r0.st, p_expected_sha256: sha(exp) }, (a, b) => a === b);
    const show = r => r.error ? 'ERR ' + r.error.code : r.data ? (r.data.ok ? 'ok' : r.data.mismatch ? 'mismatch' : JSON.stringify(r.data)) : 'ok';
    check(`port and SQL agree: ${label}`, show(q) === show(j), [show(q), show(j)]);
    check(`… and nothing written: ${label}`, show(q) === 'ok' || (await row('p1')).data === base);
  }
  // Seeded differential fuzz on adversarial stored texts (whitespace, duplicate keys, ids of every kind) and patches.
  let seedN = 20261205;
  const rnd = () => { seedN = (seedN * 1103515245 + 12345) % 2147483648; return seedN / 2147483648; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ID_POOL = [1, 2, 3, '1', '2', 'a"b', 'back\\s', 'é', '😀', 1.5, -0, 1e21, 5e-7, null, true, { x: 1 }, [1], '', ' 1', '01'];
  const ID_TEXT = ['1', '2', '3', 'a"b', 'back\\s', 'é', '😀', '1.5', '0', '1e+21', '5e-7', 'true', '{"x":1}', '[1]', '', ' 1', '01', 'null', 'nope'];
  const mkRecord = i => { const r = {}; if (rnd() < 0.85) r.id = pick(ID_POOL); if (rnd() < 0.5) r.n = pick(['x', 'y "q"', 'ü\n', ' ', '']); if (rnd() < 0.1) r.id2 = i; return r; };
  const mkElem = i => (rnd() < 0.8 ? mkRecord(i) : pick([3, 'str', null, [1, { id: 1 }], true, { id: 1, id_: 2 }]));
  const ws = () => (rnd() < 0.7 ? '' : pick([' ', '\n', '\t', '  ', '\r\n']));
  const write = (v, pretty) => {
    if (!pretty) return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + ws() + v.map(x => ws() + write(x, pretty) + ws()).join(',') + ws() + ']';
    if (v && typeof v === 'object') return '{' + ws() + Object.keys(v).map(k => ws() + JSON.stringify(k) + ws() + ':' + ws() + write(v[k], pretty) + ws()).join(',') + ws() + '}';
    return JSON.stringify(v);
  };
  const mkStored = () => {
    const pretty = rnd() < 0.4, members = [];
    for (let i = 0, nk = 1 + Math.floor(rnd() * 5); i < nk; i++) {
      const k = pick(['arr', 'arr2', 'x', 'savedAt', 'k"q', 'é', 'arr']);
      const v = rnd() < 0.7 ? Array.from({ length: Math.floor(rnd() * 6) }, (_, j) => mkElem(j)) : pick([1, 'str', { a: [1, 2] }, null, []]);
      members.push(ws() + JSON.stringify(k) + ws() + ':' + ws() + write(v, pretty) + ws());
    }
    return ws() + '{' + members.join(',') + '}' + ws();
  };
  const mkPatch = () => {
    const ops = [], used = new Set();
    for (let i = 0, n = 1 + Math.floor(rnd() * 4); i < n; i++) {
      const k = pick(['arr', 'arr2', 'x', 'savedAt', 'new1', 'k"q', 'é', 'new"2']);
      if (used.has(k)) continue; used.add(k);
      const m = rnd();
      if (m < 0.2) ops.push({ k, set: JSON.stringify(pick([1, 'v', { z: 'ü' }, [], [{ id: 1 }]])) });
      else if (m < 0.3) ops.push({ k, del: true });
      else {
        const a = {};
        if (rnd() < 0.3) a.trim = Math.floor(rnd() * 4);
        if (rnd() < 0.5) a.put = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => [pick(ID_TEXT), JSON.stringify(mkRecord(0))]);
        if (rnd() < 0.4) a.del = Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => pick(ID_TEXT));
        if (rnd() < 0.4) a.ins = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => [rnd() < 0.25 ? null : pick(ID_TEXT), JSON.stringify(mkElem(0))]);
        if (rnd() < 0.5) a.add = Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => JSON.stringify(mkElem(0)));
        ops.push({ k, a });
      }
    }
    return { v: 1, ops };
  };
  const N = Number(process.env.RS_PATCH_FUZZ || 600);
  let agree = 0;
  for (let i = 0; i < N; i++) {
    const stored = mkStored(), p = mkPatch();
    const a = await sqlRebuild(stored, p), b = portRebuild(stored, p);
    if (a === b || (a.startsWith('ERR 22023') && b.startsWith('ERR 22023'))) agree++;
    else check(`fuzz case ${i}: port == SQL`, false, { stored, patch: p, sql: a, port: b });
  }
  check(`fuzz: port == SQL on all ${N} cases`, agree === N, `${agree}/${N}`);
  console.log(`port vs SQL fuzz: ${agree}/${N} agree`);
  await db.exec('drop function public.rs_patch_text(text, jsonb, timestamptz, text)');
}

// ── Grants as declared ──
{
  const g = (await db.query(`select grantee, privilege_type from information_schema.routine_privileges where routine_name = 'rs_patch_practice_cas' order by grantee`)).rows.map(r => r.grantee + ':' + r.privilege_type);
  check('EXECUTE granted to authenticated and service_role only (plus owner)', !g.includes('anon:EXECUTE') && !g.includes('PUBLIC:EXECUTE') && g.includes('authenticated:EXECUTE') && g.includes('service_role:EXECUTE'), g);
  const can = async r => (await db.query(`select has_function_privilege($1, 'public.rs_patch_practice_cas(text,jsonb,timestamptz,text)', 'execute') e`, [r])).rows[0].e;
  check('anon cannot execute it (under the default privileges)', (await can('anon')) === false);
  check('authenticated and service_role can', (await can('authenticated')) === true && (await can('service_role')) === true);
  // The default privileges are modelled: a function revoked from PUBLIC only would stay executable by anon here, as on Supabase.
  await db.exec(`create function public.rs_grant_probe() returns int language sql as $$ select 1 $$;
    revoke all on function public.rs_grant_probe() from public;`);
  check('the harness would catch a migration that forgets anon', (await db.query(`select has_function_privilege('anon', 'public.rs_grant_probe()', 'execute') e`)).rows[0].e === true);
  await db.exec('drop function public.rs_grant_probe()');
  const def = (await db.query(`select prosecdef, proconfig from pg_proc where proname = 'rs_patch_practice_cas'`)).rows[0];
  check('SECURITY DEFINER with search_path public, pg_temp', def.prosecdef === true && JSON.stringify(def.proconfig).includes('search_path=public, pg_temp'), def);
}

console.log(`cases: ${caseCount} (${(caseBytes / 1048576).toFixed(1)} MB rebuilt); checks: ${passes} passed, ${failures} failed`);
console.log(failures ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failures ? 1 : 0);
