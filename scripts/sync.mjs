// ConferenceHub: synchronize vetted source snapshots with Supabase.
// A missing or invalid evidence source must never erase the last good snapshot.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EVIDENCE_FIELDS = new Set(['start', 'end', 'venue', 'abstract_deadline', 'early_bird_deadline', 'registration_deadline']);
const MAX_EVIDENCE_ROWS = 2000;
const MAX_EVIDENCE_BYTES = 524288;
const DATE_FIELDS = new Set(['start', 'end', 'abstract_deadline', 'early_bird_deadline', 'registration_deadline']);
const PLAIN_HOST = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/i;
const CATALOGUE_ID = /^[a-z0-9][a-z0-9-]{0,199}$/;
const isText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const isCalendarDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// The commit the data files were read from. The database refuses a snapshot whose
// committer time is older than the one it already holds (see the migration).
function checkRevision(revision) {
  if (!revision || !/^[0-9a-f]{40}$/.test(revision.sha || '') ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/.test(revision.committed_at || '')) {
    throw new Error('Invalid source revision');
  }
  return { sha: revision.sha, committed_at: revision.committed_at };
}

export function readGitRevision(run = (args) => execFileSync('git', args, { encoding: 'utf8' })) {
  const [sha, committedAt] = run(['show', '-s', '--format=%H%n%cI', 'HEAD']).trim().split('\n');
  return checkRevision({ sha, committed_at: committedAt });
}

// editionIds: the editions in the same snapshot. Evidence for anything else is refused.
// A null value means the source states that the value is not published yet. Past dates
// are kept: they are legitimate history for an edition.
export function validateEvidenceSnapshot(raw, editionIds = null) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_EVIDENCE_ROWS) {
    throw new Error('Invalid evidence source: expected a nonempty bounded array');
  }
  const rows = raw.map((item, index) => {
    if (!item || Array.isArray(item) || typeof item !== 'object' ||
      !isText(item.edition_id, 200) || !EVIDENCE_FIELDS.has(item.field) ||
      (item.value !== null && item.value !== undefined && (typeof item.value !== 'string' || item.value.length > 512)) ||
      !isText(item.source_url, 2048) || !isText(item.quote, 4000) ||
      typeof item.fetched_at !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.fetched_at)) {
      throw new Error(`Invalid evidence source row ${index + 1}`);
    }
    if (!isCalendarDate(item.fetched_at)) {
      throw new Error(`Invalid evidence source date in row ${index + 1}`);
    }
    if (editionIds && !editionIds.has(item.edition_id)) {
      throw new Error(`Evidence row ${index + 1} refers to an edition that is not in the catalogue`);
    }
    const value = item.value ?? null;
    if (value !== null && (DATE_FIELDS.has(item.field) ? !isCalendarDate(value) : !value.trim())) {
      throw new Error(`Invalid evidence value in row ${index + 1}`);
    }
    let source;
    try { source = new URL(item.source_url); } catch { throw new Error(`Invalid evidence source URL in row ${index + 1}`); }
    if (source.protocol !== 'https:' || source.username || source.password || source.port ||
      !PLAIN_HOST.test(source.hostname) || /[\s\u0000-\u001f\u007f]/.test(item.source_url) ||
      !item.source_url.toLowerCase().startsWith(`https://${source.hostname}`)) {
      throw new Error(`Invalid evidence source URL in row ${index + 1}`);
    }
    return {
      edition_id: item.edition_id, field: item.field, value: item.value ?? null,
      source_url: item.source_url, quote: item.quote, fetched_at: item.fetched_at,
    };
  });
  if (new TextEncoder().encode(JSON.stringify(rows)).length > MAX_EVIDENCE_BYTES) {
    throw new Error('Invalid evidence source: too large');
  }
  return rows;
}

export async function runSync({
  env = process.env, fetchImpl = fetch,
  readJson = (path) => JSON.parse(readFileSync(path, 'utf8')),
  readRevision = () => readGitRevision(),
  log = console.log,
} = {}) {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  const key = env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    log('SUPABASE_URL eller SUPABASE_SECRET_KEY mangler; springer synkronisering over.');
    return { skipped: true };
  }
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Invalid Supabase endpoint');
  }

  // Validate *all* sources before the first remote write.
  const sourceSeries = readJson('data/series.json');
  const sourceEditions = readJson('data/editions.json');
  const sourceEvidence = readJson('data/evidence.json');
  if (!Array.isArray(sourceSeries) || !Array.isArray(sourceEditions) ||
    sourceSeries.length === 0 || sourceEditions.length === 0 ||
    !sourceSeries.every((s) => s && CATALOGUE_ID.test(s.id ?? '')) ||
    !sourceEditions.every((e) => e && CATALOGUE_ID.test(e.id ?? ''))) {
    throw new Error('Invalid conference source arrays');
  }
  const evidence = validateEvidenceSnapshot(sourceEvidence, new Set(sourceEditions.map((e) => e.id)));
  const revision = checkRevision(readRevision());
  const series = sourceSeries.map((s) => ({
    id: s.id, name: s.name, short_name: s.short_name ?? null,
    organiser: s.organiser ?? null, topics: s.topics ?? [], frequency: s.frequency ?? null,
    official_domains: s.official_domains ?? [],
  }));
  const editions = sourceEditions.map((e) => ({
    id: e.id, series_id: e.series, name: e.name, topic: e.topic ?? null,
    start_date: e.start, end_date: e.end ?? null, venue: e.venue ?? null,
    abstract_deadline: e.abstract_deadline ?? null, early_bird_deadline: e.early_bird_deadline ?? null,
    registration_deadline: e.registration_deadline ?? null, deadline_notes: e.deadline_notes ?? {},
    links: e.links ?? [], note: e.note ?? null, status: e.status ?? 'confirmed',
    last_verified_at: e.last_verified_at ?? null, updated_at: new Date().toISOString(),
  }));
  const headers = {
    apikey: key, 'content-type': 'application/json',
    ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {}),
  };
  // One PostgREST function call is one database transaction: series, editions and
  // evidence are replaced together, or not at all. Older revisions are refused there.
  const response = await fetchImpl(`${url}/rest/v1/rpc/sync_catalogue_snapshot`, {
    method: 'POST', headers,
    body: JSON.stringify({ revision, series, editions, evidence }),
  });
  // Never reflect untrusted provider errors, which could include request data.
  if (!response.ok) throw new Error(`Supabase synchronization rejected: HTTP ${response.status}`);
  const outcome = await response.json().catch(() => null);
  if (outcome === 'stale') {
    log(`Kilden ${revision.sha.slice(0, 7)} er ældre end den, databasen har; intet ændret.`);
    return { skipped: false, stale: true, evidenceCount: 0 };
  }
  if (outcome !== 'applied') throw new Error('Supabase synchronization returned an unexpected result');
  log(`series: ${series.length}, editions: ${editions.length}, evidence: ${evidence.length} rækker synkroniseret atomisk (${revision.sha.slice(0, 7)})`);
  return { skipped: false, stale: false, evidenceCount: evidence.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runSync();
}
