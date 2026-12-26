-- 0022_prompt_ratings: numbers that show how good the generated documents are (PROMPT-QUALITY-ALL-AGENTS.md, Part C).
--   "Trace"         four new optional columns: type, length class, prompt version, result of the quality check.
--   "PromptRating"  NEW: thumbs up / down of a signed-in user for one generated document, with up to 3 fixed reasons.
-- No column can hold free text: every value is a fixed list, a short code without spaces, or a model name. No idea, no
-- answer, no document is stored here. A model name looks like "Google Gemini Flash (latest) (gemini-flash-latest)": at
-- most 5 words, then at most 2 brackets without spaces inside, 100 characters in all. A sentence does not fit; a name
-- of another shape is stored as 'other' in the rating.
-- "Trace": the columns are empty for every existing row, so nothing is rewritten; the lock lasts a moment.
-- "PromptRating".trace_id has NO foreign key on purpose: usage records are deleted after 90 days (or by "clear my
-- traces"), a rating is kept for 180 days. So a rating holds its own copy of type, length, model and version.
-- The database makes that copy itself, from the usage record. Values sent by the caller are ignored, and a rating for
-- a record that does not exist, belongs to someone else or is not a generated document is refused
-- (RATING_TRACE_NOT_FOUND, 23503).
-- target_type uses the server's RoleKey names (api/_lib/useCaseProfiles.ts) plus 'other' for a type this list does not
-- know yet. A new type needs a new migration; until then the server must write 'other'.
-- purge_old_logs(): also deletes ratings older than 180 days. Same inputs and same four answer columns as before (the
-- daily job reads those); deleted ratings are counted under "traces", so the job keeps going until they are gone.
-- delete_user_data(): exactly the 0021 function, plus "PromptRating" in the list of tables it knows.
-- Rights: run `node db/migrate.mjs roles --yes --host <host>` AFTER this. Until then the app may not use the new table
-- (503 FEATURE_NOT_READY); everything else, the daily cleanup included, keeps working.
-- The new table is empty, so plain CREATE INDEX is instant.
-- migrate:break
ALTER TABLE "Trace"
  ADD COLUMN IF NOT EXISTS target_type TEXT NULL,
  ADD COLUMN IF NOT EXISTS depth TEXT NULL,
  ADD COLUMN IF NOT EXISTS prompt_version TEXT NULL,
  ADD COLUMN IF NOT EXISTS quality_status TEXT NULL;
-- migrate:break
-- NOT VALID: no scan while the table is locked. The next statement looks at the old rows with a light lock.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Trace_quality_chk') THEN
    ALTER TABLE "Trace" ADD CONSTRAINT "Trace_quality_chk" CHECK (
      target_type IN ('coding_agent', 'image_generation', 'video_generation', 'writing', 'freelancer_brief', 'hackathon_pitch', 'no_code', 'other')
      AND depth IN ('short', 'standard', 'full')
      AND prompt_version ~ '^[A-Za-z0-9._-]{1,32}$'
      AND quality_status IN ('passed', 'improved', 'needs_attention')
    ) NOT VALID;
  END IF;
END $$;
-- migrate:break
ALTER TABLE "Trace" VALIDATE CONSTRAINT "Trace_quality_chk";
-- migrate:break
CREATE TABLE IF NOT EXISTS "PromptRating" (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  trace_id TEXT NOT NULL,
  rating TEXT NOT NULL,
  reasons TEXT[] NOT NULL DEFAULT '{}',
  target_type TEXT NOT NULL,
  depth TEXT NULL,
  model_target TEXT NOT NULL,
  prompt_version TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "PromptRating_codes_chk" CHECK (
    id ~ '^[A-Za-z0-9_-]{1,64}$'
    AND trace_id ~ '^[A-Za-z0-9_-]{1,100}$'
    AND target_type IN ('coding_agent', 'image_generation', 'video_generation', 'writing', 'freelancer_brief', 'hackathon_pitch', 'no_code', 'other')
    AND depth IN ('short', 'standard', 'full')
    AND char_length(model_target) <= 100
    AND model_target ~ '^[A-Za-z0-9._:/@+-]+( [A-Za-z0-9._:/@+-]+){0,4}( \([A-Za-z0-9._:/@+-]+\)){0,2}$'
    AND prompt_version ~ '^[A-Za-z0-9._-]{1,32}$'
  ),
  CONSTRAINT "PromptRating_rating_chk" CHECK (rating IN ('up', 'down')),
  -- 0 to 3 different reasons from the fixed list, and only with 'down'
  CONSTRAINT "PromptRating_reasons_chk" CHECK (
    reasons <@ ARRAY['ignored_my_answer', 'too_generic', 'too_long', 'too_short', 'wrong_facts', 'not_what_i_meant']
    AND cardinality(reasons) <= 3
    AND coalesce(array_ndims(reasons), 1) = 1 AND coalesce(array_lower(reasons, 1), 1) = 1
    AND (rating = 'down' OR cardinality(reasons) = 0)
    AND (cardinality(reasons) < 2 OR reasons[1] <> reasons[2])
    AND (cardinality(reasons) < 3 OR (reasons[1] <> reasons[3] AND reasons[2] <> reasons[3]))
  )
);
-- migrate:break
-- One rating per person and document: a second one replaces the first (ON CONFLICT). Also finds a person's rows when
-- the account is deleted.
CREATE UNIQUE INDEX IF NOT EXISTS "PromptRating_user_id_trace_id_key" ON "PromptRating"(user_id, trace_id);
-- migrate:break
-- For the cleanup and the report.
CREATE INDEX IF NOT EXISTS "PromptRating_created_at_idx" ON "PromptRating"(created_at);
-- migrate:break
CREATE OR REPLACE FUNCTION bedrock_rating_from_trace() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE t record;
BEGIN
  -- target_type is only set by the server on generated documents, never on rows a user adds with POST /api/traces.
  SELECT target_type, depth, prompt_version, model_target INTO t
  FROM "Trace" WHERE id = NEW.trace_id AND user_id = NEW.user_id AND target_type IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RATING_TRACE_NOT_FOUND: no generated document with this id for this account'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  NEW.target_type := t.target_type;
  NEW.depth := t.depth;
  NEW.prompt_version := t.prompt_version;
  -- same rule as in "PromptRating_codes_chk"
  NEW.model_target := CASE WHEN char_length(t.model_target) <= 100
    AND t.model_target ~ '^[A-Za-z0-9._:/@+-]+( [A-Za-z0-9._:/@+-]+){0,4}( \([A-Za-z0-9._:/@+-]+\)){0,2}$'
    THEN t.model_target ELSE 'other' END;
  RETURN NEW;
END $$;
-- migrate:break
-- Stricter than the 'owned' guard of 0011: only rating, reasons and updated_at may ever change.
CREATE OR REPLACE FUNCTION bedrock_rating_guard_update() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['rating', 'reasons', 'updated_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['rating', 'reasons', 'updated_at']) THEN
    RAISE EXCEPTION 'ROW_IMMUTABLE: only rating and reasons of a "PromptRating" row can be changed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
-- migrate:break
DROP TRIGGER IF EXISTS "PromptRating_from_trace" ON "PromptRating";
-- migrate:break
CREATE TRIGGER "PromptRating_from_trace" BEFORE INSERT ON "PromptRating"
  FOR EACH ROW EXECUTE FUNCTION bedrock_rating_from_trace();
-- migrate:break
DROP TRIGGER IF EXISTS "PromptRating_guard_update" ON "PromptRating";
-- migrate:break
CREATE TRIGGER "PromptRating_guard_update" BEFORE UPDATE ON "PromptRating"
  FOR EACH ROW EXECUTE FUNCTION bedrock_rating_guard_update();
-- migrate:break
DROP TRIGGER IF EXISTS "PromptRating_no_truncate" ON "PromptRating";
-- migrate:break
CREATE TRIGGER "PromptRating_no_truncate" BEFORE TRUNCATE ON "PromptRating"
  FOR EACH STATEMENT EXECUTE FUNCTION bedrock_block_truncate();
-- migrate:break
CREATE OR REPLACE FUNCTION purge_old_logs(p_batch integer DEFAULT 5000)
RETURNS TABLE(quota_events integer, security_logs integer, traces integer, idempotency_keys integer)
LANGUAGE plpgsql
SET search_path = public, pg_temp
SET lock_timeout = '5s'
AS $$
DECLARE a integer; b integer; c integer; d integer; e integer := 0;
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

  -- Ratings (0022). Skipped, not failed, when the app role has no rights on the table yet (roles.sql not re-run):
  -- otherwise one missing grant would stop the whole daily cleanup. db/stats.mjs then reports the late rows.
  IF has_table_privilege(current_user, '"PromptRating"', 'SELECT') AND has_table_privilege(current_user, '"PromptRating"', 'DELETE') THEN
    DELETE FROM "PromptRating" WHERE id IN (
      SELECT id FROM "PromptRating" WHERE created_at < now() - interval '180 days' LIMIT p_batch);
    GET DIAGNOSTICS e = ROW_COUNT;
  END IF;

  RETURN QUERY SELECT a, b, c + e, d;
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
    -- So is "PromptRating" (0022).
    FOR r IN
      SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass AND array_length(c.conkey, 1) = 1
        AND c.conrelid::regclass::text NOT IN ('"Prompt"', '"BranchingTree"', '"Trace"', '"SecurityLog"', '"PaymentRecord"',
                                             '"WorkflowVersion"', '"WorkflowRun"', '"WorkflowShare"', '"PromptRating"')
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
