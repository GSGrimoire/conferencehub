import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSync, validateEvidenceSnapshot, readGitRevision } from '../scripts/sync.mjs';
import { acceptedSourceUrls, refusedSourceUrls } from './db/source-url-cases.mjs';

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
const revision = { sha: 'a'.repeat(40), generation: 42 };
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
  // The database sets updated_at, so the payload depends only on the source commit.
  assert.equal('updated_at' in body.editions[0], false);
  assert.equal(requests[0][1].headers.apikey, env.SUPABASE_SECRET_KEY);
  assert.equal(requests[0][1].headers.authorization, undefined);
});

test('a snapshot the database reports as stale changes nothing and is not an error', async () => {
  const result = await use(async () => ok('stale'));
  assert.equal(result.stale, true);
  assert.equal(result.evidenceCount, 0);
});

test('same-commit retry: the payload is identical and "unchanged" is a success', async () => {
  const bodies = [];
  const fetchImpl = async (url, options) => { bodies.push(options.body); return ok(bodies.length === 1 ? 'applied' : 'unchanged'); };
  const first = await use(fetchImpl);
  await new Promise((r) => setTimeout(r, 5));
  const retry = await use(fetchImpl);
  assert.equal(bodies[0], bodies[1]);
  assert.deepEqual([first.unchanged, retry.unchanged, retry.stale], [false, true, false]);
  assert.equal(retry.evidenceCount, 0);
});

test('an unexpected RPC result is an error', async () => {
  await assert.rejects(use(async () => ok('maybe')), /unexpected result/);
  await assert.rejects(use(async () => new Response(null, { status: 204 })), /unexpected result/);
});

test('without a valid source revision nothing is read or sent', async () => {
  let calls = 0, reads = 0;
  const reader = (path) => { reads++; return fixtureReader()(path); };
  for (const bad of [() => { throw new Error('not a git checkout'); }, () => ({ sha: 'abc', generation: 1 }),
    () => ({ sha: 'b'.repeat(40), generation: 0 }), () => ({ sha: 'b'.repeat(40), generation: 1.5 }),
    () => ({ sha: 'b'.repeat(40), generation: '7' }), () => ({ sha: 'b'.repeat(40), generation: 1e15 }),
    () => ({ sha: 'b'.repeat(40), committed_at: '2026-12-01T09:00:00Z' })]) {
    await assert.rejects(use(async () => { calls++; return ok(); }, reader, bad), /revision|git checkout/);
  }
  assert.deepEqual([calls, reads], [0, 0]);
});

// A scripted git for readGitRevision. Answers by command; records every call.
const fakeGit = ({ ref = 'refs/heads/main', dirty = '', shallow = ['false'], count = '17' } = {}) => {
  const calls = [];
  const run = (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'symbolic-ref') { if (ref === null) throw new Error('detached'); return `${ref}\n`; }
    if (args[0] === 'rev-parse' && args[1] === '--verify') return `${'b'.repeat(40)}\n`;
    if (args[0] === 'status') return dirty;
    if (args[1] === '--is-shallow-repository') return `${shallow.length > 1 ? shallow.shift() : shallow[0]}\n`;
    if (args[0] === 'fetch') return '';
    if (args[1] === 'rev-list') return `${count}\n`;
    throw new Error(`unexpected git ${args.join(' ')}`);
  };
  return { run, calls };
};

test('the revision is the commit and its generation, read only from a clean main', () => {
  assert.deepEqual(readGitRevision({ ...fakeGit(), env: {} }), { sha: 'b'.repeat(40), generation: 17 });
  assert.deepEqual(readGitRevision({ ...fakeGit({ ref: 'refs/heads/other' }), env: { GITHUB_REF: 'refs/heads/main' } }),
    { sha: 'b'.repeat(40), generation: 17 });
  assert.throws(() => readGitRevision({ ...fakeGit(), env: { GITHUB_REF: 'refs/heads/test' } }), /only from main/);
  assert.throws(() => readGitRevision({ ...fakeGit({ ref: 'refs/heads/feature' }), env: {} }), /only from main/);
  assert.throws(() => readGitRevision({ ...fakeGit({ ref: null }), env: {} }), /only from main/);
  assert.throws(() => readGitRevision({ ...fakeGit({ dirty: ' M data/evidence.json\n' }), env: {} }), /uncommitted/);
  for (const count of ['0', '', 'x', '1000000000000000']) {
    assert.throws(() => readGitRevision({ ...fakeGit({ count }), env: {} }), /revision/);
  }
});

test('a shallow checkout is completed before counting, or the run stops', () => {
  const completed = fakeGit({ shallow: ['true', 'false'] });
  assert.equal(readGitRevision({ ...completed, env: {} }).generation, 17);
  assert.ok(completed.calls.includes(`fetch --quiet --no-tags --unshallow origin ${'b'.repeat(40)}`));
  assert.ok(completed.calls.indexOf(`fetch --quiet --no-tags --unshallow origin ${'b'.repeat(40)}`) <
    completed.calls.findIndex((c) => c.includes('rev-list')));
  const stuck = fakeGit({ shallow: ['true'] });
  assert.throws(() => readGitRevision({ ...stuck, env: {} }), /incomplete/);
  assert.equal(stuck.calls.some((c) => c.includes('rev-list')), false);
});

// Real git, synthetic history. Generations must rise along every fast-forward of main,
// including same-second commits, a descendant with an earlier clock and a merge whose
// first parent is a short side branch.
test('real git: every descendant has a larger generation, whatever the committer clock', () => {
  const root = mkdtempSync(join(tmpdir(), 'ch-gen-'));
  try {
    const repo = join(root, 'src');
    mkdirSync(join(repo, 'data'), { recursive: true });
    const g = (args, cwd = repo, date = '2026-12-01T10:00:00Z') => execFileSync('git', args, { cwd, encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 'Synthetic', GIT_AUTHOR_EMAIL: 'synthetic@example.org',
        GIT_COMMITTER_NAME: 'Synthetic', GIT_COMMITTER_EMAIL: 'synthetic@example.org',
        GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_CONFIG_NOSYSTEM: '1', HOME: root } });
    const commit = (text, date) => {
      writeFileSync(join(repo, 'data', 'evidence.json'), JSON.stringify(text));
      g(['add', 'data/evidence.json']); g(['commit', '-q', '-m', text], repo, date);
      return readGitRevision({ run: (args) => g(args), env: { GITHUB_REF: 'refs/heads/main' } });
    };
    g(['init', '-q', '-b', 'main']);
    const r1 = commit('one', '2026-12-01T10:00:00Z');
    const r2 = commit('two, same second', '2026-12-01T10:00:00Z');
    const r3 = commit('three, clock 30 days behind', '2026-11-01T10:00:00Z');
    assert.equal(g(['show', '-s', '--format=%ct', r2.sha]), g(['show', '-s', '--format=%ct', r1.sha]));
    assert.ok(Number(g(['show', '-s', '--format=%ct', r3.sha])) < Number(g(['show', '-s', '--format=%ct', r2.sha])));
    // Side branch from r1 with one commit; it merges main and main fast-forwards to the merge.
    g(['checkout', '-q', '-b', 'side', r1.sha]);
    writeFileSync(join(repo, 'side.txt'), 'side');
    g(['add', 'side.txt']); g(['commit', '-q', '-m', 'side'], repo, '2026-10-01T10:00:00Z');
    g(['merge', '-q', '--no-edit', 'main'], repo, '2026-10-01T10:00:00Z');
    g(['checkout', '-q', 'main']); g(['merge', '-q', '--ff-only', 'side']);
    const r4 = readGitRevision({ run: (args) => g(args), env: { GITHUB_REF: 'refs/heads/main' } });
    // A first-parent count would not rise here (3 then 3); the reachable count does.
    assert.equal(Number(g(['rev-list', '--first-parent', '--count', r4.sha])) <= r3.generation, true);
    const gens = [r1, r2, r3, r4].map((r) => r.generation);
    assert.deepEqual(gens, [1, 2, 3, 5]);
    // A shallow clone (as actions/checkout makes) is completed and counts the same.
    const shallow = join(root, 'shallow');
    g(['clone', '-q', '--depth', '1', '--branch', 'main', `file://${repo}`, shallow], root);
    assert.equal(g(['rev-list', '--count', 'HEAD'], shallow).trim(), '1');
    assert.deepEqual(readGitRevision({ run: (args) => g(args, shallow), env: {} }), r4);
    // Uncommitted catalogue data is refused.
    writeFileSync(join(shallow, 'data', 'evidence.json'), '"edited"');
    assert.throws(() => readGitRevision({ run: (args) => g(args, shallow), env: {} }), /uncommitted/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
    [{ ...source, source_url: 'https://conference.example/a b' }], [{ ...source, quote: ' \n ' }],
    [{ ...source, source_url: 'https://conference.example:443/2027' }]]) {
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

test('source links follow the shared cases, including the explicit :443 port', () => {
  for (const source_url of acceptedSourceUrls) {
    assert.equal(validateEvidenceSnapshot([{ ...source, source_url }]).length, 1, source_url);
  }
  for (const source_url of refusedSourceUrls) {
    assert.throws(() => validateEvidenceSnapshot([{ ...source, source_url }]), /URL|row/, source_url);
  }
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

test('a request that never answers is aborted and fails the run', async () => {
  let signal;
  // Like fetch: pending until the signal aborts. The guard timer fails a missing timeout.
  const hanging = (url, options) => new Promise((resolve, reject) => {
    signal = options.signal;
    const guard = setTimeout(() => reject(new Error('no timeout')), 2000);
    signal?.addEventListener('abort', () => { clearTimeout(guard); reject(signal.reason); });
  });
  await assert.rejects(runSync({ env, readJson: fixtureReader(), fetchImpl: hanging,
    readRevision: () => revision, log: () => {}, timeoutMs: 20 }), { name: 'TimeoutError' });
  assert.equal(signal.aborted, true);
});

test('overlapping runs each send their own revision; ordering is decided by the database', async () => {
  const submissions = [];
  const fetchImpl = async (url, options) => {
    const position = submissions.push(JSON.parse(options.body).revision);
    await new Promise(resolve => setImmediate(resolve));
    return ok(position === 1 ? 'applied' : 'stale');
  };
  const older = { sha: 'c'.repeat(40), generation: 41 };
  const results = await Promise.all([use(fetchImpl), use(fetchImpl, fixtureReader(), () => older)]);
  assert.deepEqual(submissions, [revision, older]);
  assert.deepEqual(results.map((r) => r.stale), [false, true]);
});

test('no configured credentials skips synchronizer without reading data or making requests', async () => {
  const result = await runSync({ env: {}, readJson: () => { throw Error('unexpected read'); },
    fetchImpl: () => { throw Error('unexpected network'); }, log: () => {} });
  assert.equal(result.skipped, true);
});

test('migration restricts execution, locks, and checks the generation under the lock', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261128213000_atomic_evidence_sync.sql', import.meta.url), 'utf8');
  assert.match(sql, /SECURITY INVOKER/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.sync_catalogue_snapshot[^;]+FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.sync_catalogue_snapshot[^;]+TO service_role/i);
  assert.match(sql, /REVOKE ALL ON public\.catalogue_sync_state FROM PUBLIC, anon, authenticated/i);
  const lock = sql.search(/pg_advisory_xact_lock/i);
  const order = sql.search(/rev_generation < held\.revision_generation/);
  assert.ok(lock > 0 && lock < sql.search(/SELECT \* INTO held/) && lock < order);
  assert.ok(order > 0 && order < sql.search(/INSERT INTO public\.series/));
  // Ordering never uses the committer clock.
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /committed_at|revision_time/);
  assert.match(sql, /DELETE FROM public\.evidence WHERE true;[\s\S]*INSERT INTO public\.evidence/i);
});

// Text checks only: PGlite and embedded-postgres load neither safeupdate nor PostgREST.
test('migration suits hosted Supabase: qualified DELETE/UPDATE and no retryable error codes', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261128213000_atomic_evidence_sync.sql', import.meta.url), 'utf8')
    .replace(/--.*$/gm, '');
  // safeupdate rejects any DELETE or UPDATE statement without a WHERE clause.
  // Matched anywhere, not only at a statement start; GRANT and DO UPDATE SET are not writes.
  const writes = sql.match(/\b(DELETE\s+FROM|UPDATE\s+(?!SET\b|ON\b))[^;]*/gi) ?? [];
  assert.equal(writes.length, 1);
  for (const statement of writes) assert.match(statement, /\sWHERE\s+\S/i);
  // Class 40 (40001, 40P01) means "try again"; a conflict here is permanent.
  assert.doesNotMatch(sql, /'40[0-9A-Z]{3}'|serialization_failure|deadlock_detected/i);
  const conflicts = [...sql.matchAll(/RAISE EXCEPTION '(conflicting_\w+)' USING ERRCODE = '(\w{5})'/g)];
  assert.deepEqual(conflicts.map((m) => [m[1], m[2]]), [['conflicting_catalogue_revision', 'PT409'],
    ['conflicting_catalogue_payload', 'PT409'], ['conflicting_catalogue_revision', 'PT409']]);
  assert.equal([...sql.matchAll(/conflicting_/g)].length, conflicts.length);
});
