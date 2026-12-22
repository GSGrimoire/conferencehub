-- Execute only after independent Full review and approved migration release.
-- The synchronizer replaces the whole public catalogue (series, editions, evidence) in
-- one transaction, and refuses a snapshot older than the one already applied. Invoker
-- rights: only the existing service_role synchronizer may call it. No definer escalation.
--
-- Ordering (round 3): a snapshot is ordered by the generation of its source commit on
-- main, the number of commits reachable from it (git rev-list --count, full history).
-- Every descendant commit has a strictly larger generation, whatever its clock says, so a
-- later fast-forward of main is never refused. Committer time is not used.
-- Rules under the lock, against the held revision:
--   lower generation, other commit            -> 'stale', nothing written
--   higher generation, other commit           -> 'applied'
--   same commit, same payload digest          -> 'unchanged', nothing written (a retry of
--                                                 the same run or of the same commit)
--   same commit, other payload digest         -> conflicting_catalogue_payload
--   same generation, other commit, or the same
--   commit with another generation            -> conflicting_catalogue_revision
-- An error rolls back every write; the held revision and catalogue stay as they were.
-- The conflicts are permanent, so they use PT409 (PostgREST answers HTTP 409). Never use
-- 40001 here: it means "try again", and affected PostgREST versions then retry forever.

-- Which source revision the database holds. Nobody but service_role can read or change it.
CREATE TABLE IF NOT EXISTS public.catalogue_sync_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision_generation bigint NOT NULL CHECK (revision_generation > 0),
  revision_sha text NOT NULL CHECK (revision_sha ~ '^[0-9a-f]{40}$'),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.catalogue_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalogue_sync_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.catalogue_sync_state TO service_role;

-- Replaced by sync_catalogue_snapshot (never released).
DROP FUNCTION IF EXISTS public.replace_evidence_snapshot(jsonb);

CREATE OR REPLACE FUNCTION public.sync_catalogue_snapshot(
  revision jsonb, series jsonb, editions jsonb, evidence jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  rev_sha text;
  rev_generation bigint;
  digest text;
  held public.catalogue_sync_state%ROWTYPE;
  row_count integer;
BEGIN
  -- Revision: the commit the snapshot was read from and its generation (see above).
  -- Exactly these two keys; the generation is a positive integer below 2^53.
  IF jsonb_typeof(revision) IS DISTINCT FROM 'object'
    OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(revision) AS keys(k)) IS DISTINCT FROM ARRAY['generation', 'sha']
    OR jsonb_typeof(revision->'sha') IS DISTINCT FROM 'string'
    OR (revision->>'sha') !~ '^[0-9a-f]{40}$'
    OR jsonb_typeof(revision->'generation') IS DISTINCT FROM 'number'
    OR (revision->>'generation') !~ '^[1-9][0-9]{0,14}$'
  THEN
    RAISE EXCEPTION 'invalid_catalogue_revision' USING ERRCODE = '22023';
  END IF;
  rev_sha := revision->>'sha';
  rev_generation := (revision->>'generation')::bigint;

  IF jsonb_typeof(series) IS DISTINCT FROM 'array' OR jsonb_array_length(series) NOT BETWEEN 1 AND 500
    OR jsonb_typeof(editions) IS DISTINCT FROM 'array' OR jsonb_array_length(editions) NOT BETWEEN 1 AND 2000
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(series) s(item)
               WHERE jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR (item->>'id') !~ '^[a-z0-9][a-z0-9-]{0,199}$')
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(editions) e(item)
               WHERE jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR (item->>'id') !~ '^[a-z0-9][a-z0-9-]{0,199}$')
  THEN
    RAISE EXCEPTION 'invalid_catalogue_snapshot' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(evidence) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_evidence_snapshot' USING ERRCODE = '22023';
  END IF;
  row_count := jsonb_array_length(evidence);
  IF row_count < 1 OR row_count > 2000 OR pg_column_size(evidence) > 524288 THEN
    RAISE EXCEPTION 'invalid_evidence_snapshot_size' USING ERRCODE = '22023';
  END IF;
  -- Same rules as validateEvidenceSnapshot in scripts/sync.mjs.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(evidence) AS entry(item)
    WHERE jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR jsonb_typeof(item->'edition_id') IS DISTINCT FROM 'string'
      -- Evidence must belong to an edition in this same snapshot.
      OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(editions) e(ed) WHERE ed->>'id' = item->>'edition_id')
      OR jsonb_typeof(item->'field') IS DISTINCT FROM 'string'
      OR (item->>'field') NOT IN (
        'start', 'end', 'venue', 'abstract_deadline',
        'early_bird_deadline', 'registration_deadline'
      )
      OR NOT (item ? 'value')
      OR jsonb_typeof(item->'value') NOT IN ('null', 'string')
      OR length(item->>'value') > 512
      -- A date field holds a calendar date (past dates are legitimate history).
      OR ((item->>'field') <> 'venue' AND item->>'value' IS NOT NULL
          AND (item->>'value') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$')
      OR ((item->>'field') = 'venue' AND item->>'value' IS NOT NULL AND (item->>'value') !~ '[^[:space:]]')
      OR jsonb_typeof(item->'source_url') IS DISTINCT FROM 'string'
      OR length(item->>'source_url') > 2048
      OR (item->>'source_url') !~* '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?([/?#][^\u0001-\u0020\u007f-\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*)?$'
      OR jsonb_typeof(item->'quote') IS DISTINCT FROM 'string'
      OR length(item->>'quote') NOT BETWEEN 1 AND 4000
      OR (item->>'quote') !~ '[^[:space:]]'
      OR jsonb_typeof(item->'fetched_at') IS DISTINCT FROM 'string'
      OR (item->>'fetched_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  ) THEN
    RAISE EXCEPTION 'invalid_evidence_snapshot_row' USING ERRCODE = '22023';
  END IF;
  -- Impossible calendar dates (2027-02-30) fail the cast and abort here.
  PERFORM (item->>'value')::date, (item->>'fetched_at')::date
  FROM jsonb_array_elements(evidence) AS entry(item)
  WHERE (item->>'field') <> 'venue' AND item->>'value' IS NOT NULL;
  PERFORM (item->>'fetched_at')::date FROM jsonb_array_elements(evidence) AS entry(item);

  -- The same commit always yields the same payload; jsonb text is normalized.
  digest := encode(sha256(convert_to(jsonb_build_array(series, editions, evidence)::text, 'UTF8')), 'hex');

  -- Writers serialize. The revision check runs under the lock, so a delayed older run
  -- cannot overwrite a newer snapshot that committed while it waited.
  PERFORM pg_advisory_xact_lock(20261128, 10);
  SELECT * INTO held FROM public.catalogue_sync_state WHERE singleton;
  IF FOUND THEN
    IF rev_sha = held.revision_sha THEN
      IF rev_generation <> held.revision_generation THEN
        RAISE EXCEPTION 'conflicting_catalogue_revision' USING ERRCODE = 'PT409';
      END IF;
      IF digest <> held.payload_sha256 THEN
        RAISE EXCEPTION 'conflicting_catalogue_payload' USING ERRCODE = 'PT409';
      END IF;
      -- Retry of the same commit (same run or a re-run): already held, nothing to write.
      RETURN 'unchanged';
    END IF;
    IF rev_generation < held.revision_generation THEN
      RETURN 'stale';
    END IF;
    IF rev_generation = held.revision_generation THEN
      -- Two different commits with one generation cannot both be on a fast-forward main.
      RAISE EXCEPTION 'conflicting_catalogue_revision' USING ERRCODE = 'PT409';
    END IF;
  END IF;

  INSERT INTO public.series (id, name, short_name, organiser, topics, frequency, official_domains)
  SELECT id, name, short_name, organiser, coalesce(topics, '{}'), frequency, coalesce(official_domains, '{}')
  FROM jsonb_populate_recordset(NULL::public.series, series)
  ON CONFLICT (id) DO UPDATE SET
    name = excluded.name, short_name = excluded.short_name, organiser = excluded.organiser,
    topics = excluded.topics, frequency = excluded.frequency, official_domains = excluded.official_domains;

  INSERT INTO public.editions (id, series_id, name, topic, start_date, end_date, venue,
    abstract_deadline, early_bird_deadline, registration_deadline, deadline_notes, links,
    note, status, last_verified_at, updated_at)
  SELECT id, series_id, name, topic, start_date, end_date, venue,
    abstract_deadline, early_bird_deadline, registration_deadline,
    coalesce(deadline_notes, '{}'), coalesce(links, '[]'), note,
    coalesce(status, 'confirmed'), last_verified_at, now()
  FROM jsonb_populate_recordset(NULL::public.editions, editions)
  ON CONFLICT (id) DO UPDATE SET
    series_id = excluded.series_id, name = excluded.name, topic = excluded.topic,
    start_date = excluded.start_date, end_date = excluded.end_date, venue = excluded.venue,
    abstract_deadline = excluded.abstract_deadline, early_bird_deadline = excluded.early_bird_deadline,
    registration_deadline = excluded.registration_deadline, deadline_notes = excluded.deadline_notes,
    links = excluded.links, note = excluded.note, status = excluded.status,
    last_verified_at = excluded.last_verified_at, updated_at = excluded.updated_at;

  -- Every row, on purpose. Hosted Supabase loads safeupdate for API connections, which
  -- rejects a DELETE without a WHERE clause, also inside a function.
  DELETE FROM public.evidence WHERE true;
  INSERT INTO public.evidence (edition_id, field, value, source_url, quote, fetched_at)
  SELECT edition_id, field, value, source_url, quote, fetched_at::timestamptz
  FROM jsonb_to_recordset(evidence) AS row_data (
    edition_id text, field text, value text, source_url text,
    quote text, fetched_at text
  );

  INSERT INTO public.catalogue_sync_state (singleton, revision_generation, revision_sha, payload_sha256, applied_at)
  VALUES (true, rev_generation, rev_sha, digest, now())
  ON CONFLICT (singleton) DO UPDATE SET
    revision_generation = excluded.revision_generation, revision_sha = excluded.revision_sha,
    payload_sha256 = excluded.payload_sha256, applied_at = excluded.applied_at;
  -- Any cast, foreign-key or insert failure rolls back every write above.
  RETURN 'applied';
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_catalogue_snapshot(jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_catalogue_snapshot(jsonb, jsonb, jsonb, jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
