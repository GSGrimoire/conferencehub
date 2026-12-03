import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSync, validateEvidenceSnapshot, readGitRevision } from '../scripts/sync.mjs';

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
const revision = { sha: 'a'.repeat(40), committed_at: '2026-12-01T10:00:00+01:00' };
const ok = (outcome = 'applied') => new Response(JSON.stringify(outcome), { status: 200, headers: { 'content-type': 'application/json' } });
const use = (fetchImpl, readJson = fixtureReader(), readRevision = () => revision) =>
  runSync({ env, readJson, fetchImpl, readRevision, log: () => {} });
const RPC = '/rest/v1/rpc/sync_catalogue_snapshot';

test('one RPC carries the revision and the whole catalogue; no table writes or DELETE', async () => {
  const requests = [];
  const result = await use(async (url, options) => { requests.push([url, options]); return ok(); });
  assert.equal(result.evidenceCount, 1);
  assert.equal(result.stale, false);
  assert.deepEqual(requests.map(([url]) => new URL(url).pathname), [RPC]);
  assert.equal(requests[0][1].method, 'POST');
  const body = JSON.parse(requests[0][1].body);
  assert.deepEqual(Object.keys(body).sort(), ['editions', 'evidence', 'revision', 'series']);
  assert.deepEqual(body.revision, revision);
  assert.deepEqual(body.evidence, originals);
  assert.equal(body.editions[0].id, 'synthetic-2027');
  assert.equal(requests[0][1].headers.apikey, env.SUPABASE_SECRET_KEY);
  assert.equal(requests[0][1].headers.authorization, undefined);
});

test('a snapshot the database reports as stale changes nothing and is not an error', async () => {
  const result = await use(async () => ok('stale'));
  assert.equal(result.stale, true);
  assert.equal(result.evidenceCount, 0);
});

test('an unexpected RPC result is an error', async () => {
  await assert.rejects(use(async () => ok('maybe')), /unexpected result/);
  await assert.rejects(use(async () => new Response(null, { status: 204 })), /unexpected result/);
});

test('without a valid source revision nothing is sent', async () => {
  let calls = 0;
  for (const bad of [() => { throw new Error('not a git checkout'); }, () => ({ sha: 'abc', committed_at: 'now' })]) {
    await assert.rejects(use(async () => { calls++; return ok(); }, fixtureReader(), bad));
  }
  assert.throws(() => readGitRevision(() => 'abc\nyesterday\n'), /revision/);
  assert.deepEqual(readGitRevision(() => `${'b'.repeat(40)}\n2026-12-01T09:00:00Z\n`),
    { sha: 'b'.repeat(40), committed_at: '2026-12-01T09:00:00Z' });
  assert.equal(calls, 0);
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
    [{ ...source, fetched_at: '2026-02-30' }], [{ ...source, value: {} }],
    // Well-typed but wrong: unknown edition, a date field without a date, impossible date,
    // blank venue, odd hosts and whitespace in the link.
    [{ ...source, edition_id: 'absent-from-source' }], [{ ...source, value: 'not a date' }],
    [{ ...source, field: 'end', value: '2027-02-30' }], [{ ...source, field: 'venue', value: '   ' }],
    [{ ...source, source_url: 'https://127.0.0.1/x' }], [{ ...source, source_url: 'https://localhost/' }],
    [{ ...source, source_url: 'https://conference.example/a b' }], [{ ...source, quote: ' \n ' }]]) {
    await assert.rejects(use(async () => { calls++; return ok(); }, fixtureReader(value)));
  }
  assert.equal(calls, 0);
});

test('malformed series or editions are rejected before any request', async () => {
  let calls = 0;
  await assert.rejects(use(async () => { calls++; return ok(); }, path => path.endsWith('series.json') ? null : fixtureReader()(path)));
  await assert.rejects(use(async () => { calls++; return ok(); }, path => path.endsWith('editions.json') ? [] : fixtureReader()(path)));
  await assert.rejects(use(async () => { calls++; return ok(); }, path => path.endsWith('editions.json') ? [{ id: 'Bad ID' }] : fixtureReader()(path)));
  assert.equal(calls, 0);
});

test('legitimate evidence: past dates, unpublished values and venues are accepted', () => {
  const rows = validateEvidenceSnapshot([
    { ...source, field: 'abstract_deadline', value: '2026-01-15' },
    { ...source, field: 'registration_deadline', value: null },
    { ...source, field: 'venue', value: 'Bella Center, København' },
  ], new Set(['synthetic-2027']));
  assert.equal(rows.length, 3);
});

test('bounded source rejects payloads with too many rows and oversized fields', () => {
  assert.throws(() => validateEvidenceSnapshot(Array(2001).fill(source)), /bounded array/);
  assert.throws(() => validateEvidenceSnapshot([{ ...source, quote: 'x'.repeat(4001) }]), /row/);
  assert.throws(() => validateEvidenceSnapshot([{ ...source, source_url: 'https://user:pass@conference.example' }]), /URL/);
});

test('rejected transactional replacement never issues compensating or table requests', async () => {
  const paths = [];
  await assert.rejects(use(async (url) => {
    paths.push(new URL(url).pathname);
    return new Response('sensitive echo', { status: 409 });
  }), (error) => /HTTP 409/.test(error.message) && !/sensitive/.test(error.message));
  assert.deepEqual(paths, [RPC]);
});

test('overlapping runs each send their own revision; ordering is decided by the database', async () => {
  const submissions = [];
  const fetchImpl = async (url, options) => {
    const position = submissions.push(JSON.parse(options.body).revision);
    await new Promise(resolve => setImmediate(resolve));
    return ok(position === 1 ? 'applied' : 'stale');
  };
  const older = { sha: 'c'.repeat(40), committed_at: '2026-11-30T10:00:00Z' };
  const results = await Promise.all([use(fetchImpl), use(fetchImpl, fixtureReader(), () => older)]);
  assert.deepEqual(submissions, [revision, older]);
  assert.deepEqual(results.map((r) => r.stale), [false, true]);
});

test('no configured credentials skips synchronizer without reading data or making requests', async () => {
  const result = await runSync({ env: {}, readJson: () => { throw Error('unexpected read'); },
    fetchImpl: () => { throw Error('unexpected network'); }, log: () => {} });
  assert.equal(result.skipped, true);
});

test('migration restricts execution, locks, and checks the revision under the lock', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261128213000_atomic_evidence_sync.sql', import.meta.url), 'utf8');
  assert.match(sql, /SECURITY INVOKER/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.sync_catalogue_snapshot[^;]+FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.sync_catalogue_snapshot[^;]+TO service_role/i);
  assert.match(sql, /REVOKE ALL ON public\.catalogue_sync_state FROM PUBLIC, anon, authenticated/i);
  const lock = sql.search(/pg_advisory_xact_lock/i);
  assert.ok(lock > 0 && lock < sql.search(/rev_time < held\.revision_time/));
  assert.ok(sql.search(/rev_time < held\.revision_time/) < sql.search(/INSERT INTO public\.series/));
  assert.match(sql, /DELETE FROM public\.evidence;[\s\S]*INSERT INTO public\.evidence/i);
});
