\set ON_ERROR_STOP on
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA sparks_runtime;
CREATE SCHEMA cron;
CREATE TABLE sparks_runtime.control(id text primary key,writes_enabled boolean);
INSERT INTO sparks_runtime.control VALUES('live_sparks',true);
CREATE TABLE sparks_runtime.documents(source_path text primary key,fields jsonb not null,create_time text,update_time text);
CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
\ir ../server/sql/mining-2026-close-refunds.sql
INSERT INTO sparks_runtime.documents(source_path,fields) VALUES
('qa_sparks_wallets/fixture','{"balance":{"integerValue":"100"},"balanceYear":{"integerValue":"2026"},"memberYearEarned":{"integerValue":"900"},"totalEarned":{"integerValue":"1800"},"finalCollection2026Crafted":{"booleanValue":true},"miningBoostOwned":{"integerValue":"2"},"miningBoostAvailablePurchaseIds":{"arrayValue":{"values":[{"stringValue":"mining-boost-buy-2026-12-04-1"},{"stringValue":"mining-boost-buy-2026-12-04-2"}]}}}'),
('qa_sparks_wallets/fixture/history/mining-boost-buy-2026-12-04-1','{"source":{"stringValue":"mining-boost-purchase"},"rewardId":{"stringValue":"mining-lucky-boost"},"amount":{"integerValue":"-25"},"status":{"stringValue":"Completed"},"createdAt":{"stringValue":"2026-12-04T03:00:00Z"}}'),
('qa_sparks_wallets/fixture/history/mining-boost-buy-2026-12-04-2','{"source":{"stringValue":"mining-boost-purchase"},"rewardId":{"stringValue":"mining-lucky-boost"},"amount":{"integerValue":"-30"},"status":{"stringValue":"Completed"},"createdAt":{"stringValue":"2026-12-04T03:00:00Z"}}'),
('qa_sparks_wallets/invalid','{"balance":{"integerValue":"100"},"balanceYear":{"integerValue":"2026"},"miningBoostOwned":{"integerValue":"1"}}');
DO $$
DECLARE w jsonb; result integer; err boolean:=false;
BEGIN
  IF sparks_runtime.mining_close_refund_one('fixture','2026-12-31 16:04:59+07')<>0 THEN RAISE EXCEPTION 'early refund'; END IF;
  UPDATE sparks_runtime.control SET writes_enabled=false;
  IF sparks_runtime.mining_close_refund_one('fixture','2026-12-31 16:05+07')<>0 THEN RAISE EXCEPTION 'ignored pause'; END IF;
  UPDATE sparks_runtime.control SET writes_enabled=true;
  result:=sparks_runtime.mining_close_refund_one('fixture','2026-12-31 16:05+07');
  IF result<>2 THEN RAISE EXCEPTION 'unit count'; END IF;
  SELECT fields INTO w FROM sparks_runtime.documents WHERE source_path='qa_sparks_wallets/fixture';
  IF w#>>'{balance,integerValue}'<>'155' OR w#>>'{memberYearEarned,integerValue}'<>'900'
    OR w#>>'{totalEarned,integerValue}'<>'1800' OR w#>>'{finalCollection2026Crafted,booleanValue}'<>'true'
    OR w#>>'{miningBoostOwned,integerValue}'<>'0'
    OR w#>>'{miningBoostRefunded,integerValue}'<>'2' THEN RAISE EXCEPTION 'incorrect settlement'; END IF;
  IF sparks_runtime.mining_close_refund_one('fixture','2026-12-31 16:10+07')<>0 THEN RAISE EXCEPTION 'duplicate refund'; END IF;
  IF (SELECT count(*) FROM sparks_runtime.documents WHERE source_path LIKE 'qa_sparks_wallets/fixture/history/refund-%')<>2 THEN RAISE EXCEPTION 'missing history'; END IF;
  IF sparks_runtime.mining_close_refund_one('invalid','2027-01-01 00:00+07')<>0 THEN RAISE EXCEPTION 'late refund'; END IF;
  BEGIN
    PERFORM sparks_runtime.mining_close_refund_one('invalid','2026-12-31 16:05+07');
  EXCEPTION WHEN OTHERS THEN err:=true; END;
  IF NOT err THEN RAISE EXCEPTION 'unverified inventory accepted'; END IF;
  IF has_function_privilege('anon','sparks_runtime.mining_close_refund_one(text,timestamptz)','EXECUTE') OR has_function_privilege('service_role','sparks_runtime.mining_close_refund_all()','EXECUTE') THEN RAISE EXCEPTION 'unexpected privilege'; END IF;
  RAISE NOTICE 'PASS exact paid receipt refunds, idempotency, time gate, maintenance, history, carryover balance and private grants';
END $$;
