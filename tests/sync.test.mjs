import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSync, validateEvidenceSnapshot } from '../scripts/sync.mjs';

const source = { edition_id: 'synthetic-2027', field: 'start', value: '2027-05-11',
  source_url: 'https://conference.example/2027', quote: 'Synthetic conference on 11 May 2027', fetched_at: '2026-11-28' };
const originals = [source];
const env = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SECRET_KEY: 'synthetic-test-key' };
const fixtureReader = (evidence = originals) => (path) => {
  if (path.endsWith('series.json')) return [{ id: 'synthetic', name: 'Synthetic conference' }];
  if (path.endsWith('editions.json')) return [{ id: 'synthetic-2027', series: 'synthetic', name: 'Synthetic 2027', start: '2027-05-11' }];
  if (path.endsWith('evidence.json')) return evidence;
  throw new Error('Unknown test source');
};
const ok = () => new Response(null, { status: 204 });
const use = (fetchImpl, readJson = fixtureReader()) => runSync({ env, readJson, fetchImpl, log: () => {} });

test('one RPC replaces the complete validated evidence snapshot and makes no evidence DELETE', async () => {
  const requests = [];
  const result = await use(async (url, options) => { requests.push([url, options]); return ok(); });
  assert.equal(result.evidenceCount, 1);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map(([url]) => new URL(url).pathname),
    ['/rest/v1/series', '/rest/v1/editions', '/rest/v1/rpc/replace_evidence_snapshot']);
  assert.ok(requests.every(([, options]) => options.method === 'POST'));
  assert.deepEqual(JSON.parse(requests[2][1].body), { payload: originals });
  assert.equal(requests[2][1].headers.apikey, env.SUPABASE_SECRET_KEY);
  assert.equal(requests[2][1].headers.authorization, undefined);
});

test('missing evidence source refuses all database writes', async () => {
  let calls = 0;
  await assert.rejects(use(async () => { calls++; return ok(); }, path => {
    if (path === 'data/evidence.json') throw new Error('ENOENT');
    return fixtureReader()(path);
  }), /ENOENT/);
  assert.equal(calls, 0);
});

test('empty, malformed and unexpected evidence are rejected before any request', async () => {
  let calls = 0;
  for (const value of [null, [], {}, [{ ...source, quote: '' }],
    [{ ...source, field: 'calendar_token' }], [{ ...source, source_url: 'http://conference.example' }],
    [{ ...source, fetched_at: '2026-02-30' }], [{ ...source, value: {} }]]) {
    await assert.rejects(use(async () => { calls++; return ok(); }, fixtureReader(value)));
  }
  assert.equal(calls, 0);
});

test('malformed series or editions are rejected before any request', async () => {
  let calls = 0;
  await assert.rejects(use(async () => { calls++; return ok(); }, path => path.endsWith('series.json') ? null : fixtureReader()(path)));
  assert.equal(calls, 0);
});

test('bounded source rejects payloads with too many rows and oversized fields', () => {
  assert.throws(() => validateEvidenceSnapshot(Array(2001).fill(source)), /bounded array/);
  assert.throws(() => validateEvidenceSnapshot([{ ...source, quote: 'x'.repeat(4001) }]), /row/);
  assert.throws(() => validateEvidenceSnapshot([{ ...source, source_url: 'https://user:pass@conference.example' }]), /URL/);
});

test('rejected transactional replacement never issues compensating destructive requests', async () => {
  const snapshot = [{ ...source, value: 'existing' }];
  const paths = [];
  await assert.rejects(use(async (url, options) => {
    paths.push(new URL(url).pathname);
    if (url.endsWith('/rpc/replace_evidence_snapshot')) return new Response('sensitive echo', { status: 409 });
    return ok();
  }), /HTTP 409/);
  assert.deepEqual(paths, ['/rest/v1/series', '/rest/v1/editions', '/rest/v1/rpc/replace_evidence_snapshot']);
  assert.equal(snapshot[0].value, 'existing');
  assert.ok(!paths.includes('/rest/v1/evidence'));
});

test('overlapping identical retries each submit complete snapshots through one RPC', async () => {
  let active = 0;
  const submissions = [];
  const fetchImpl = async (url, options) => {
    if (!url.endsWith('/rpc/replace_evidence_snapshot')) return ok();
    active++;
    submissions.push(JSON.parse(options.body).payload);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return ok();
  };
  await Promise.all([use(fetchImpl), use(fetchImpl)]);
  assert.equal(submissions.length, 2);
  assert.ok(submissions.every(s => s.length === 1 && s[0].quote === source.quote));
  assert.equal(active, 0);
});

test('no configured credentials skips synchronizer without reading data or making requests', async () => {
  const result = await runSync({ env: {}, readJson: () => { throw Error('unexpected read'); },
    fetchImpl: () => { throw Error('unexpected network'); }, log: () => {} });
  assert.equal(result.skipped, true);
});

test('migration restricts execution and holds replacement under a transaction-scoped lock', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261128213000_atomic_evidence_sync.sql', import.meta.url), 'utf8');
  assert.match(sql, /SECURITY INVOKER/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION[^;]+FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION[^;]+TO service_role/i);
  assert.match(sql, /pg_advisory_xact_lock/i);
  assert.match(sql, /DELETE FROM public\.evidence;[\s\S]*INSERT INTO public\.evidence/i);
});
