-- 0022 down: removes "PromptRating" and the four quality columns of "Trace", and puts purge_old_logs() (0004 + 0012)
-- and delete_user_data() (0021) back.
-- REFUSES (nothing is changed) while any rating exists. Roll back the CODE instead: the table is harmless when unused.
-- The labels in the four "Trace" columns (type, length, version, check result) ARE lost; the usage records stay.
-- Deploy code that does not write these columns BEFORE running this.
-- migrate:break
DO $$
BEGIN
  IF to_regclass('public."PromptRating"') IS NOT NULL AND EXISTS (SELECT 1 FROM "PromptRating") THEN
    RAISE EXCEPTION 'PROMPT_RATINGS_HAVE_DATA: "PromptRating" holds ratings. Undoing 0022 would delete them. Nothing was changed.';
  END IF;
END $$;
-- migrate:break
-- Both functions first, so they never name a missing table.
CREATE OR REPLACE FUNCTION purge_old_logs(p_batch integer DEFAULT 5000)
RETURNS TABLE(quota_events integer, security_logs integer, traces integer, idempotency_keys integer)
LANGUAGE plpgsql
SET search_path = public, pg_temp
SET lock_timeout = '5s'
AS $$
DECLARE a integer; b integer; c integer; d integer;
BEGIN
  DELETE FROM "QuotaEvent" WHERE id IN (
    SELECT id FROM "QuotaEvent" WHERE created_at < clock_timestamp() - interval '1 day' LIMIT p_batch);
  GET DIAGNOSTICS a = ROW_COUNT;

  DELETE FROM "SecurityLog" WHERE id IN (
    SELECT id FROM "SecurityLog"
    WHERE (event_type LIKE 'AI\_QUOTA\_%' AND created_at < (now() AT TIME ZONE 'UTC') - interval '1 day')
       OR created_at < (now() AT TIME ZONE 'UTC') - interval '90 days'
    LIMIT p_batch);
  GET DIAGNOSTICS b = ROW_COUNT;

  DELETE FROM "Trace" WHERE id IN (
    SELECT id FROM "Trace" WHERE created_at < (now() AT TIME ZONE 'UTC') - interval '90 days' LIMIT p_batch);
  GET DIAGNOSTICS c = ROW_COUNT;

  DELETE FROM "IdempotencyKey" WHERE id IN (
    SELECT id FROM "IdempotencyKey" WHERE expires_at < (now() AT TIME ZONE 'UTC') LIMIT p_batch);
  GET DIAGNOSTICS d = ROW_COUNT;

  RETURN QUERY SELECT a, b, c, d;
END $$;
-- migrate:break
CREATE OR REPLACE FUNCTION delete_user_data(p_user_id text)
RETURNS TABLE(deleted_user boolean, prompts integer, workflows integer, traces integer,
              quota_events integer, idempotency_keys integer, logs_unlinked integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
AS $$
DECLARE
  r record;
  n bigint;
  v_prompts integer := 0;
  v_workflows integer := 0;
  v_traces integer := 0;
  v_quota integer := 0;
  v_idem integer := 0;
  v_logs integer := 0;
  v_found boolean;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RAISE EXCEPTION 'USER_ID_REQUIRED: an account id is needed' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Same lock order as api/billing/verify-payment.ts (order rows first, then the account row): no deadlock when a
  -- payment is verified while the account is being deleted.
  PERFORM 1 FROM "PaymentRecord" WHERE user_id = p_user_id ORDER BY id FOR UPDATE;
  PERFORM 1 FROM "User" WHERE id = p_user_id FOR UPDATE;
  v_found := FOUND;

  IF v_found THEN
    -- any other table with a foreign key to "User" that still holds records for this account: refuse.
    -- "PaymentRecord" is handled below (unpaid orders deleted, paid ones unlinked), so it is not in this check.
    -- "WorkflowVersion", "WorkflowRun", "WorkflowShare" (0021) are removed with the account (ON DELETE CASCADE).
    FOR r IN
      SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass AND array_length(c.conkey, 1) = 1
        AND c.conrelid::regclass::text NOT IN ('"Prompt"', '"BranchingTree"', '"Trace"', '"SecurityLog"', '"PaymentRecord"',
                                             '"WorkflowVersion"', '"WorkflowRun"', '"WorkflowShare"')
    LOOP
      EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', r.tbl, r.col) INTO n USING p_user_id;
      IF n > 0 THEN
        RAISE EXCEPTION 'OTHER_RECORDS: % record(s) in % depend on this account; nothing was deleted. Decide what to do with them first.', n, r.tbl
          USING ERRCODE = 'restrict_violation';
      END IF;
    END LOOP;

    SELECT count(*) INTO v_prompts FROM "Prompt" WHERE user_id = p_user_id;
    SELECT count(*) INTO v_workflows FROM "BranchingTree" WHERE user_id = p_user_id;
    SELECT count(*) INTO v_traces FROM "Trace" WHERE user_id = p_user_id;
    SELECT count(*) INTO v_logs FROM "SecurityLog" WHERE user_id = p_user_id;
    -- Rows that break a size rule added NOT VALID (0005) cannot be updated, which would block the automatic
    -- user_id -> NULL; remove only those.
    DELETE FROM "SecurityLog" WHERE user_id = p_user_id
      AND (char_length(message) > 2000 OR char_length(coalesce(ip_address, '')) > 64
           OR char_length(event_type) > 100 OR char_length(coalesce(endpoint, '')) > 200);

    -- Orders nobody paid: nothing to keep. Everything else (paid): keep the row, drop the link to the person.
    DELETE FROM "PaymentRecord" WHERE user_id = p_user_id AND status = 'created';
    UPDATE "PaymentRecord" SET user_id = NULL, updated_at = NOW() WHERE user_id = p_user_id;
  END IF;

  DELETE FROM "QuotaEvent" WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_quota = ROW_COUNT;
  DELETE FROM "IdempotencyKey" WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_idem = ROW_COUNT;

  IF v_found THEN
    DELETE FROM "User" WHERE id = p_user_id;
  END IF;

  RETURN QUERY SELECT v_found, v_prompts, v_workflows, v_traces, v_quota, v_idem, v_logs;
END $$;
-- migrate:break
DROP TABLE IF EXISTS "PromptRating";
-- migrate:break
DROP FUNCTION IF EXISTS bedrock_rating_guard_update();
-- migrate:break
DROP FUNCTION IF EXISTS bedrock_rating_from_trace();
-- migrate:break
ALTER TABLE "Trace" DROP CONSTRAINT IF EXISTS "Trace_quality_chk";
-- migrate:break
ALTER TABLE "Trace"
  DROP COLUMN IF EXISTS quality_status,
  DROP COLUMN IF EXISTS prompt_version,
  DROP COLUMN IF EXISTS depth,
  DROP COLUMN IF EXISTS target_type;
