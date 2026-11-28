-- Execute only after independent Full review and approved migration release.
-- An invoker-rights PostgREST function means only the existing service_role
-- synchronizer can replace the public evidence snapshot. No definer escalation.
CREATE OR REPLACE FUNCTION public.replace_evidence_snapshot(payload jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  row_count integer;
BEGIN
  IF jsonb_typeof(payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_evidence_snapshot' USING ERRCODE = '22023';
  END IF;
  row_count := jsonb_array_length(payload);
  IF row_count < 1 OR row_count > 2000 OR pg_column_size(payload) > 524288 THEN
    RAISE EXCEPTION 'invalid_evidence_snapshot_size' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(payload) AS entry(item)
    WHERE jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR jsonb_typeof(item->'edition_id') IS DISTINCT FROM 'string'
      OR length(item->>'edition_id') NOT BETWEEN 1 AND 200
      OR jsonb_typeof(item->'field') IS DISTINCT FROM 'string'
      OR (item->>'field') NOT IN (
        'start', 'end', 'venue', 'abstract_deadline',
        'early_bird_deadline', 'registration_deadline'
      )
      OR NOT (item ? 'value')
      OR jsonb_typeof(item->'value') NOT IN ('null', 'string')
      OR length(item->>'value') > 512
      OR jsonb_typeof(item->'source_url') IS DISTINCT FROM 'string'
      OR length(item->>'source_url') NOT BETWEEN 9 AND 2048
      OR (item->>'source_url') NOT LIKE 'https://%'
      OR jsonb_typeof(item->'quote') IS DISTINCT FROM 'string'
      OR length(item->>'quote') NOT BETWEEN 1 AND 4000
      OR jsonb_typeof(item->'fetched_at') IS DISTINCT FROM 'string'
      OR (item->>'fetched_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  ) THEN
    RAISE EXCEPTION 'invalid_evidence_snapshot_row' USING ERRCODE = '22023';
  END IF;

  -- Concurrent calls serialize: readers see either the previous committed
  -- snapshot or the complete replacement, never the delete/insert interval.
  PERFORM pg_advisory_xact_lock(20261128, 10);
  DELETE FROM public.evidence;
  INSERT INTO public.evidence (edition_id, field, value, source_url, quote, fetched_at)
  SELECT edition_id, field, value, source_url, quote, fetched_at::timestamptz
  FROM jsonb_to_recordset(payload) AS row_data (
    edition_id text, field text, value text, source_url text,
    quote text, fetched_at text
  );
  -- Any cast, foreign-key, or insert failure rolls back the DELETE too.
  RETURN row_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.replace_evidence_snapshot(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_evidence_snapshot(jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
