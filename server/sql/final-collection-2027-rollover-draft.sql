-- DRAFT migration: apply only after staging verification and approval of the
-- complete release. Based on live sparks_runtime.documents Firestore JSON shape
-- and existing CAS/advisory lock scheme. No write before Bangkok year 2027.
BEGIN;

CREATE OR REPLACE FUNCTION sparks_runtime.final_collection_rollover_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $body$
DECLARE
  old_year text := COALESCE(OLD.fields #>> '{balanceYear,integerValue}', '2026');
  old_balance text := OLD.fields #>> '{balance,integerValue}';
BEGIN
  IF OLD.source_path ~ '^qa_sparks_wallets/[a-z0-9._-]{1,64}$'
    AND extract(year FROM clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::integer = 2027
    AND old_year = '2026'
    AND OLD.fields #>> '{finalCollection2026Crafted,booleanValue}' = 'true'
  THEN
    -- Fail closed if a 2027 write beats the rollover job. Do not guess whether
    -- a legacy writer calculated its debit from zero or from the old balance.
    -- A retry after rollover uses the actual, new 2027 wallet.
    IF NEW.fields #>> '{balanceYear,integerValue}' IS DISTINCT FROM '2027'
      OR NEW.fields #>> '{balance,integerValue}' IS DISTINCT FROM old_balance
      OR NEW.fields #>> '{finalCollection2026CarriedAmount,integerValue}' IS DISTINCT FROM old_balance
      OR COALESCE(NEW.fields #>> '{finalCollection2026CarriedAt,stringValue}','') = ''
      OR NEW.fields #>> '{memberYear,integerValue}' IS DISTINCT FROM '2027'
      OR NEW.fields #>> '{memberYearEarned,integerValue}' IS DISTINCT FROM '0'
      OR NEW.fields #>> '{finalCollection2026Crafted,booleanValue}' IS DISTINCT FROM 'true'
    THEN
      RAISE EXCEPTION 'FINAL_COLLECTION_ROLLOVER_PENDING' USING ERRCODE='40001';
    END IF;
  END IF;
  RETURN NEW;
END;
$body$;

CREATE OR REPLACE FUNCTION sparks_runtime.final_collection_rollover_one(p_username text)
RETURNS boolean LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $body$
DECLARE
  wallet_path text := 'qa_sparks_wallets/' || p_username;
  player_path text := 'qa_sparks_reward_settings/final-collection-2026-player-' || p_username;
  ledger_path text := wallet_path || '/history/final-collection-2026-rollover';
  w sparks_runtime.documents%ROWTYPE;
  old_balance text;
  stamp text;
  next_fields jsonb;
BEGIN
  IF extract(year FROM clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::integer <> 2027
    OR p_username !~ '^[a-z0-9._-]{1,64}$' THEN RETURN false; END IF;
  PERFORM 1 FROM sparks_runtime.control WHERE id='live_sparks' AND writes_enabled=true FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wallet_path,0));
  SELECT * INTO w FROM sparks_runtime.documents WHERE source_path=wallet_path FOR UPDATE;
  IF NOT FOUND OR w.fields #>> '{finalCollection2026Crafted,booleanValue}' IS DISTINCT FROM 'true'
    OR COALESCE(w.fields #>> '{balanceYear,integerValue}','2026') <> '2026' THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM sparks_runtime.documents WHERE source_path=ledger_path)
    OR COALESCE(w.fields #>> '{finalCollection2026CarriedAt,stringValue}','') <> ''
    THEN RAISE EXCEPTION 'FINAL_COLLECTION_INCONSISTENT_ROLLOVER'; END IF;
  IF NOT EXISTS(SELECT 1 FROM sparks_runtime.documents
    WHERE source_path=player_path AND fields #>> '{crafted,booleanValue}'='true')
    THEN RAISE EXCEPTION 'FINAL_COLLECTION_CRAFT_PROOF_MISSING'; END IF;
  old_balance := w.fields #>> '{balance,integerValue}';
  IF COALESCE(old_balance,'') !~ '^[0-9]{1,18}$' THEN RAISE EXCEPTION 'FINAL_COLLECTION_INVALID_BALANCE'; END IF;
  stamp := to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  next_fields := w.fields || jsonb_build_object(
    'balanceYear',jsonb_build_object('integerValue','2027'),
    'memberYear',jsonb_build_object('integerValue','2027'),
    'memberYearEarned',jsonb_build_object('integerValue','0'),
    'finalCollection2026CarriedAt',jsonb_build_object('stringValue',stamp),
    'finalCollection2026CarriedAmount',jsonb_build_object('integerValue',old_balance),
    'updatedAt',jsonb_build_object('stringValue',stamp));
  UPDATE sparks_runtime.documents SET fields=next_fields,update_time=stamp WHERE source_path=wallet_path;
  INSERT INTO sparks_runtime.documents(source_path,fields,create_time,update_time)
    VALUES(ledger_path,jsonb_build_object(
      'createdAt',jsonb_build_object('stringValue',stamp),
      'type',jsonb_build_object('stringValue','event'),
      'source',jsonb_build_object('stringValue','final-collection-2026'),
      'title',jsonb_build_object('stringValue','Sparks Transfer 2027'),
      'detail',jsonb_build_object('stringValue','ยกยอดคะแนนคงเหลือ '||old_balance||' Sparks จากปี 2026'),
      'amount',jsonb_build_object('integerValue','0'),
      'carriedAmount',jsonb_build_object('integerValue',old_balance),
      'balanceAfter',jsonb_build_object('integerValue',old_balance),
      'performedBy',jsonb_build_object('stringValue','system'),
      'status',jsonb_build_object('stringValue','Completed')),stamp,stamp);
  RETURN true;
END;
$body$;

CREATE OR REPLACE FUNCTION sparks_runtime.final_collection_rollover_all()
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $body$
DECLARE
  u text; done integer:=0; failed integer:=0;
BEGIN
  IF extract(year FROM clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::integer <> 2027
    THEN RETURN jsonb_build_object('status','not-due','done',0); END IF;
  PERFORM 1 FROM sparks_runtime.control WHERE id='live_sparks' AND writes_enabled=true FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','paused','done',0); END IF;
  FOR u IN SELECT split_part(source_path,'/',2) FROM sparks_runtime.documents
    WHERE source_path ~ '^qa_sparks_wallets/[a-z0-9._-]{1,64}$'
      AND fields #>> '{finalCollection2026Crafted,booleanValue}'='true'
      AND COALESCE(fields #>> '{balanceYear,integerValue}','2026')='2026'
    ORDER BY source_path
  LOOP
    BEGIN
      IF sparks_runtime.final_collection_rollover_one(u) THEN done:=done+1; END IF;
    EXCEPTION WHEN OTHERS THEN
      failed:=failed+1;
      RAISE WARNING 'FINAL_COLLECTION_ROLLOVER_ACCOUNT_FAILED: % [%]',u,SQLSTATE;
    END;
  END LOOP;
  RETURN jsonb_build_object('status',CASE WHEN failed>0 THEN 'retry-required' ELSE 'complete' END,'done',done,'failed',failed);
END;
$body$;

REVOKE ALL ON FUNCTION sparks_runtime.final_collection_rollover_guard() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION sparks_runtime.final_collection_rollover_one(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION sparks_runtime.final_collection_rollover_all() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS final_collection_rollover_guard ON sparks_runtime.documents;
CREATE TRIGGER final_collection_rollover_guard BEFORE UPDATE ON sparks_runtime.documents
FOR EACH ROW EXECUTE FUNCTION sparks_runtime.final_collection_rollover_guard();

-- Production verified cron.timezone=GMT. At 17:00 GMT on Dec 31 it is 00:00
-- Jan 1 in Bangkok. Repeat every five minutes for the first local calendar day.
-- Both jobs are named/idempotent and the function is a no-op in other years.
SELECT cron.schedule('final-collection-2027-rollover-evening','*/5 17-23 31 12 *',
  'SELECT sparks_runtime.final_collection_rollover_all()');
SELECT cron.schedule('final-collection-2027-rollover-day','*/5 0-16 1 1 *',
  'SELECT sparks_runtime.final_collection_rollover_all()');
-- Retry daily during 2027 in case a prolonged maintenance exceeds Jan 1.
SELECT cron.schedule('final-collection-2027-rollover-recovery','5 17 * * *',
  'SELECT sparks_runtime.final_collection_rollover_all()');
COMMIT;
-- Review cron.job_run_details at Jan 1 and manually retry the function if required.
-- Must be tested in staging with simultaneous native transfer and bridge writes
-- before enabling SPARKS_FINAL_COLLECTION_2026_ENABLED.
