const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const source = readFileSync(path.join(__dirname, '../../supabase/functions/pacs-ingest/index.ts'), 'utf8')
  .replace(/^import .*;$/gm, '');
const script = new vm.Script(stripTypeScriptTypes(source));

function ingestClient() {
  let handler;
  const saved = new Map();
  const sb = {
    from(table) {
      if (table === 'rs_ingest_tokens') return {
        select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { practice_id: 'demo' } }),
        update: () => ({ eq: () => Promise.resolve({}) })
      };
      if (table === 'radscheduler') return {
        select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { data: '{}' } })
      };
      if (table === 'rs_reports') return {
        upsert(row) {
          saved.set(row.report_uid, { ...saved.get(row.report_uid), ...row });
          return Promise.resolve({});
        }
      };
      throw Error('Unexpected database operation');
    }
  };
  script.runInNewContext({ Deno: { env: { get: () => 'fixture' } }, createClient: () => sb,
    serve: fn => { handler = fn; }, Response, Request, Date, TextEncoder, TextDecoder, crypto: webcrypto });
  return async payload => {
    const res = await handler(new Request('https://example.invalid', { method: 'POST',
      headers: { authorization: 'Bearer fixture' }, body: JSON.stringify(payload) }));
    assert.equal(res.status, 200);
    return saved.get((await res.json()).report_uid);
  };
}

test('HL7 OBR-7 supplies the performed calendar day independently of OBR-22', async () => {
  const ingest = ingestClient();
  const fields = Array(23).fill('');
  fields[0] = 'OBR'; fields[3] = 'study'; fields[7] = '20251231235500-0600'; fields[22] = '20260101123000+0000';
  const report = await ingest({ format: 'hl7', message: 'MSH|fixture\r'+fields.join('|')+'\rOBX|1|TX|||Synthetic text' });
  assert.equal(report.service_date, '2025-12-31');
  assert.equal(report.signed_at, '2026-01-01T12:30:00.000Z');
});

test('FHIR effective dateTime or period start supplies the local service date', async () => {
  const ingest = ingestClient();
  const resource = { resourceType: 'DiagnosticReport', issued: '2026-01-01T09:00:00Z', conclusion: 'Synthetic text' };
  const timed = await ingest({ format: 'fhir', resource: { ...resource, id: 'timed', effectiveDateTime:'2025-12-31T23:50:00-06:00' } });
  assert.equal(timed.service_date, '2025-12-31');
  assert.equal(timed.signed_at, '2026-01-01T09:00:00.000Z');
  const period = await ingest({ format: 'fhir', resource: { ...resource, id: 'period', effectivePeriod: { start:'2024-02-29' } } });
  assert.equal(period.service_date, '2024-02-29');
  const partial = await ingest({ format: 'fhir', resource: { ...resource, id: 'partial', effectiveDateTime:'2025-12' } });
  assert.equal(partial.service_date, undefined);
  const absent = await ingest({ format: 'fhir', resource: { ...resource, id: 'absent' } });
  assert.equal(absent.service_date, undefined);
});

test('JSON service dates survive an undated addendum and accept a corrected date', async () => {
  const ingest = ingestClient();
  const payload = { accession: 'study', report_text: 'Synthetic text', signed_at:'2026-01-02T12:00:00Z' };
  assert.equal((await ingest({ ...payload, date_of_service:'2025-12-31' })).service_date, '2025-12-31');
  assert.equal((await ingest({ ...payload, report_text:'Synthetic addendum' })).service_date, '2025-12-31');
  assert.equal((await ingest({ ...payload, service_date:'2026-02-29' })).service_date, '2025-12-31');
  assert.equal((await ingest({ ...payload, service_date:'2026-01-01' })).service_date, '2026-01-01');
  assert.equal((await ingest({ ...payload, accession:'new' })).service_date, undefined);
});
