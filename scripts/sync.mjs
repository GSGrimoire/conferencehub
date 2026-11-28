// ConferenceHub: synchronize vetted source snapshots with Supabase.
// A missing or invalid evidence source must never erase the last good snapshot.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EVIDENCE_FIELDS = new Set(['start', 'end', 'venue', 'abstract_deadline', 'early_bird_deadline', 'registration_deadline']);
const MAX_EVIDENCE_ROWS = 2000;
const MAX_EVIDENCE_BYTES = 524288;
const isText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

export function validateEvidenceSnapshot(raw) {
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
    const date = new Date(`${item.fetched_at}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== item.fetched_at) {
      throw new Error(`Invalid evidence source date in row ${index + 1}`);
    }
    let source;
    try { source = new URL(item.source_url); } catch { throw new Error(`Invalid evidence source URL in row ${index + 1}`); }
    if (source.protocol !== 'https:' || source.username || source.password || source.port) {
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
  if (!Array.isArray(sourceSeries) || !Array.isArray(sourceEditions)) {
    throw new Error('Invalid conference source arrays');
  }
  const evidence = validateEvidenceSnapshot(sourceEvidence);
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
  async function write(path, rows, prefer) {
    const response = await fetchImpl(`${url}${path}`, {
      method: 'POST', headers: { ...headers, prefer }, body: JSON.stringify(rows),
    });
    // Never reflect untrusted provider errors, which could include request data.
    if (!response.ok) throw new Error(`Supabase synchronization rejected: HTTP ${response.status}`);
  }
  await write('/rest/v1/series?on_conflict=id', series, 'resolution=merge-duplicates,return=minimal');
  log(`series: ${series.length} rækker synkroniseret`);
  await write('/rest/v1/editions?on_conflict=id', editions, 'resolution=merge-duplicates,return=minimal');
  log(`editions: ${editions.length} rækker synkroniseret`);
  // One PostgREST function call executes as one database transaction.
  // The migration revokes anonymous and authenticated execution permission.
  await write('/rest/v1/rpc/replace_evidence_snapshot', { payload: evidence }, 'return=minimal');
  log(`evidence: ${evidence.length} rækker synkroniseret atomisk`);
  return { skipped: false, evidenceCount: evidence.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runSync();
}
