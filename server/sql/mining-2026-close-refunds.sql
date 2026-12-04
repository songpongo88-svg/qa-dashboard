-- Private, scheduled closure refund. No balance changes before 31 Dec 16:05 Bangkok.
-- Match the existing per-purchase refund ledger key and wallet lock protocol.
CREATE OR REPLACE FUNCTION sparks_runtime.mining_close_refund_one(p_username text,p_at timestamptz)
RETURNS integer LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $body$
DECLARE
  wp text := 'qa_sparks_wallets/'||p_username;
  w sparks_runtime.documents%ROWTYPE;
  purchase sparks_runtime.documents%ROWTYPE;
  q jsonb;
  pid text;
  rp text;
  owned integer;
  refund_count integer := 0;
  amount bigint;
  current_balance bigint;
  stamp text;
  fields_next jsonb;
BEGIN
  IF p_at < timestamptz '2026-12-31 16:05:00+07' OR p_at >= timestamptz '2027-01-01 00:00:00+07'
    OR p_username !~ '^[a-z0-9._-]{1,64}$' THEN RETURN 0; END IF;
  PERFORM 1 FROM sparks_runtime.control WHERE id='live_sparks' AND writes_enabled=true FOR SHARE;
  IF NOT FOUND THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wp,0));
  SELECT * INTO w FROM sparks_runtime.documents WHERE source_path=wp FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  owned:=coalesce((w.fields#>>'{miningBoostOwned,integerValue}')::integer,0);
  IF owned=0 THEN RETURN 0; END IF;
  IF owned<0 OR COALESCE(w.fields#>>'{balanceYear,integerValue}','2026') <> '2026'
    OR COALESCE(w.fields#>>'{balance,integerValue}','') !~ '^[0-9]{1,15}$'
    THEN RAISE EXCEPTION 'MINING_CLOSE_INVALID_WALLET'; END IF;
  q:=coalesce(w.fields#>'{miningBoostAvailablePurchaseIds,arrayValue,values}','[]'::jsonb);
  IF jsonb_typeof(q)<>'array' OR jsonb_array_length(q)<>owned
    OR (SELECT count(DISTINCT x->>'stringValue') FROM jsonb_array_elements(q) x)<>owned
    THEN RAISE EXCEPTION 'MINING_CLOSE_UNVERIFIED_INVENTORY'; END IF;
  current_balance:=(w.fields#>>'{balance,integerValue}')::bigint;
  stamp:=to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  -- Per-account all-or-nothing: every unit must have a genuine, unused paid receipt.
  FOR pid IN SELECT x->>'stringValue' FROM jsonb_array_elements(q) x LOOP
    IF pid IS NULL OR pid !~ '^mining-boost-buy-2026-[0-9]{2}-[0-9]{2}-[123]$'
      THEN RAISE EXCEPTION 'MINING_CLOSE_INVALID_PURCHASE_ID'; END IF;
    SELECT * INTO purchase FROM sparks_runtime.documents WHERE source_path=wp||'/history/'||pid;
    IF NOT FOUND OR purchase.fields#>>'{source,stringValue}' IS DISTINCT FROM 'mining-boost-purchase'
      OR purchase.fields#>>'{rewardId,stringValue}' IS DISTINCT FROM 'mining-lucky-boost'
      OR COALESCE(purchase.fields#>>'{amount,integerValue}','') !~ '^-[1-9][0-9]{0,6}$'
      OR COALESCE(purchase.fields#>>'{status,stringValue}','') <> 'Completed'
      OR extract(year FROM (purchase.fields#>>'{createdAt,stringValue}')::timestamptz AT TIME ZONE 'Asia/Bangkok')<>2026
      THEN RAISE EXCEPTION 'MINING_CLOSE_INVALID_PURCHASE'; END IF;
    rp:=wp||'/history/refund-'||pid;
    IF EXISTS(SELECT 1 FROM sparks_runtime.documents WHERE source_path=rp)
      THEN RAISE EXCEPTION 'MINING_CLOSE_ALREADY_REFUNDED_BUT_STILL_OWNED'; END IF;
    amount:=-(purchase.fields#>>'{amount,integerValue}')::bigint;
    current_balance:=current_balance+amount;
    refund_count:=refund_count+1;
    INSERT INTO sparks_runtime.documents(source_path,fields,create_time,update_time)
      VALUES(rp,jsonb_build_object(
        'createdAt',jsonb_build_object('stringValue',stamp),
        'type',jsonb_build_object('stringValue','earn'),
        'source',jsonb_build_object('stringValue','reward-refund'),
        'title',jsonb_build_object('stringValue','Reward Sparks Refunded'),
        'detail',jsonb_build_object('stringValue','คืน Mining Lucky Boost ที่ไม่ได้ใช้ เนื่องจากปิดเหมือง 31 ธันวาคม 2026'),
        'reason',jsonb_build_object('stringValue','Mining Game 2026 closed'),
        'rewardId',jsonb_build_object('stringValue','mining-lucky-boost'),
        'referenceId',jsonb_build_object('stringValue',pid),
        'amount',jsonb_build_object('integerValue',amount::text),
        'quantity',jsonb_build_object('integerValue','-1'),
        'inventoryAfter',jsonb_build_object('integerValue',(owned-refund_count)::text),
        'balanceAfter',jsonb_build_object('integerValue',current_balance::text),
        'performedBy',jsonb_build_object('stringValue','system'),
        'status',jsonb_build_object('stringValue','Completed')),stamp,stamp);
  END LOOP;
  IF current_balance>9007199254740991 THEN RAISE EXCEPTION 'MINING_CLOSE_BALANCE_OVERFLOW'; END IF;
  fields_next:=w.fields||jsonb_build_object(
    'balance',jsonb_build_object('integerValue',current_balance::text),
    'balanceYear',jsonb_build_object('integerValue','2026'),
    'miningBoostOwned',jsonb_build_object('integerValue','0'),
    'miningBoostAvailablePurchaseIds',jsonb_build_object('arrayValue',jsonb_build_object('values','[]'::jsonb)),
    'miningBoostRefunded',jsonb_build_object('integerValue',(coalesce((w.fields#>>'{miningBoostRefunded,integerValue}')::bigint,0)+refund_count)::text),
    'miningCloseRefundAt',jsonb_build_object('stringValue',stamp),
    'updatedAt',jsonb_build_object('stringValue',stamp));
  UPDATE sparks_runtime.documents SET fields=fields_next,update_time=stamp WHERE source_path=wp;
  RETURN refund_count;
END;
$body$;
CREATE OR REPLACE FUNCTION sparks_runtime.mining_close_refund_all()
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $body$
DECLARE
  at_time timestamptz:=clock_timestamp();
  u text; done integer:=0; units integer:=0; failed integer:=0; n integer;
BEGIN
  IF at_time < timestamptz '2026-12-31 16:05:00+07' OR at_time >= timestamptz '2027-01-01 00:00:00+07'
    THEN RETURN jsonb_build_object('status','not-due','accounts',0,'units',0); END IF;
  PERFORM 1 FROM sparks_runtime.control WHERE id='live_sparks' AND writes_enabled=true FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','paused','accounts',0,'units',0); END IF;
  FOR u IN SELECT split_part(source_path,'/',2) FROM sparks_runtime.documents
    WHERE source_path ~ '^qa_sparks_wallets/[a-z0-9._-]{1,64}$'
      AND COALESCE(fields#>>'{miningBoostOwned,integerValue}','0') ~ '^[0-9]+$'
      AND (fields#>>'{miningBoostOwned,integerValue}')::bigint>0
    ORDER BY source_path
  LOOP
    EXIT WHEN clock_timestamp() >= timestamptz '2027-01-01 00:00:00+07';
    BEGIN
      n:=sparks_runtime.mining_close_refund_one(u,clock_timestamp());
      IF n>0 THEN done:=done+1;units:=units+n; END IF;
    EXCEPTION WHEN OTHERS THEN
      failed:=failed+1;
      RAISE WARNING 'MINING_CLOSE_REFUND_ACCOUNT_FAILED: % [%]',u,SQLSTATE;
    END;
  END LOOP;
  RETURN jsonb_build_object('status',CASE WHEN failed>0 THEN 'retry-required' ELSE 'complete' END,'accounts',done,'units',units,'failed',failed);
END;
$body$;
REVOKE ALL ON FUNCTION sparks_runtime.mining_close_refund_one(text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION sparks_runtime.mining_close_refund_all() FROM PUBLIC,anon,authenticated,service_role;
-- cron.timezone verified GMT. 09:05 UTC = 16:05 Bangkok; final run 23:55 Bangkok.
SELECT cron.schedule('mining-2026-close-refunds','*/5 9-16 31 12 *',
  'SELECT sparks_runtime.mining_close_refund_all()');
