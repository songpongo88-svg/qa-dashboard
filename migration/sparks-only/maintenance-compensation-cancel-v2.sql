-- Allow cancellation of future Dashboard intervals only; preserve prior history and existing grants.
BEGIN;
ALTER TABLE sparks_runtime.maintenance_incidents DROP CONSTRAINT maintenance_incidents_state_check;
ALTER TABLE sparks_runtime.maintenance_incidents ADD CONSTRAINT maintenance_incidents_state_check
 CHECK(state IN ('scheduled','closed','settled','review','cancelled'));
CREATE OR REPLACE FUNCTION public.qa_sparks_maintenance_compensation_v1(
 p_action text, p_key text DEFAULT NULL,p_start_at timestamptz DEFAULT NULL,
 p_planned_end_at timestamptz DEFAULT NULL,p_auto_close boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor text; role_name text; row_data sparks_runtime.maintenance_incidents%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Verified owner session required' USING ERRCODE='42501'; END IF;
 SELECT lower(trim(username)),role INTO actor,role_name FROM public.sparks_verified_identity_v1() LIMIT 1;
 IF actor IS DISTINCT FROM 'songpon' OR role_name IS DISTINCT FROM 'Quality Assurance' THEN
   RAISE EXCEPTION 'Owner only' USING ERRCODE='42501'; END IF;
 IF p_action='list' THEN
  RETURN (SELECT coalesce(jsonb_agg(r),'[]'::jsonb) FROM (
    SELECT id,source,incident_key,start_at,planned_end_at,actual_end_at,state,settled_at,
      (SELECT count(*)::integer FROM sparks_runtime.maintenance_awards a WHERE a.incident_id=i.id) AS award_count,
      (SELECT coalesce(sum(amount),0)::integer FROM sparks_runtime.maintenance_awards a WHERE a.incident_id=i.id) AS sparks_paid,
      last_error
    FROM sparks_runtime.maintenance_incidents i ORDER BY start_at DESC LIMIT 25) r);
 ELSIF p_action='schedule' THEN
  IF p_key IS NULL OR length(p_key)>150 OR p_key !~ '^dashboard-[0-9TZ:.-]{15,45}$' THEN
    RAISE EXCEPTION 'Invalid maintenance key' USING ERRCODE='22023'; END IF;
  IF p_start_at IS NULL OR p_start_at<now()-interval '15 minutes' OR
     p_start_at>now()+interval '30 days' OR
     (p_planned_end_at IS NOT NULL AND
       (p_planned_end_at<=p_start_at OR p_planned_end_at>p_start_at+interval '31 days')) THEN
    RAISE EXCEPTION 'Invalid maintenance interval' USING ERRCODE='22023'; END IF;
  INSERT INTO sparks_runtime.maintenance_incidents
    (source,incident_key,start_at,planned_end_at,auto_close,created_by)
  VALUES('dashboard',p_key,p_start_at,p_planned_end_at,coalesce(p_auto_close,false),actor)
  ON CONFLICT(source,incident_key) DO NOTHING;
  SELECT * INTO row_data FROM sparks_runtime.maintenance_incidents
   WHERE source='dashboard' AND incident_key=p_key;
  RETURN jsonb_build_object('id',row_data.id,'state',row_data.state,'startAt',row_data.start_at);
 ELSIF p_action='cancel' THEN
  IF p_key IS NULL OR p_key !~ '^dashboard-[0-9TZ:.-]{15,45}
  IF p_key IS NULL OR length(p_key)>150 THEN RAISE EXCEPTION 'Missing maintenance key' USING ERRCODE='22023'; END IF;
  UPDATE sparks_runtime.maintenance_incidents SET actual_end_at=clock_timestamp(),updated_at=clock_timestamp()
    WHERE source='dashboard' AND incident_key=p_key AND state='scheduled' AND actual_end_at IS NULL
    RETURNING * INTO row_data;
  IF row_data.id IS NULL THEN
    SELECT * INTO row_data FROM sparks_runtime.maintenance_incidents WHERE source='dashboard' AND incident_key=p_key;
  END IF;
  IF row_data.id IS NULL THEN RAISE EXCEPTION 'Maintenance incident not registered' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('id',row_data.id,'state',row_data.state,'actualEndAt',row_data.actual_end_at);
 END IF;
 RAISE EXCEPTION 'Unsupported compensation action' USING ERRCODE='22023';
END;
$$;
REVOKE ALL ON FUNCTION public.qa_sparks_maintenance_compensation_v1(text,text,timestamptz,timestamptz,boolean)
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.qa_sparks_maintenance_compensation_v1(text,text,timestamptz,timestamptz,boolean)
 TO authenticated; THEN
    RAISE EXCEPTION 'Invalid maintenance key' USING ERRCODE='22023'; END IF;
  SELECT * INTO row_data FROM sparks_runtime.maintenance_incidents
   WHERE source='dashboard' AND incident_key=p_key FOR UPDATE;
  IF row_data.id IS NULL THEN
    -- Preserve a tombstone so a delayed schedule registration cannot recreate a cancelled interval.
    IF substring(p_key from 11)::timestamptz <= clock_timestamp() THEN
      RAISE EXCEPTION 'Maintenance schedule is no longer in the future' USING ERRCODE='22023'; END IF;
    INSERT INTO sparks_runtime.maintenance_incidents(source,incident_key,start_at,state,created_by)
      VALUES('dashboard',p_key,substring(p_key from 11)::timestamptz,'cancelled',actor)
      ON CONFLICT(source,incident_key) DO NOTHING;
    SELECT * INTO row_data FROM sparks_runtime.maintenance_incidents
     WHERE source='dashboard' AND incident_key=p_key FOR UPDATE;
  END IF;
  IF row_data.state='cancelled' THEN
    RETURN jsonb_build_object('id',row_data.id,'state',row_data.state);
  END IF;
  IF row_data.state<>'scheduled' OR row_data.start_at<=clock_timestamp() OR row_data.actual_end_at IS NOT NULL
     OR EXISTS(SELECT 1 FROM sparks_runtime.maintenance_awards WHERE incident_id=row_data.id) THEN
    RAISE EXCEPTION 'Cannot cancel an active or processed maintenance incident' USING ERRCODE='22023'; END IF;
  UPDATE sparks_runtime.maintenance_incidents SET state='cancelled',auto_close=false,updated_at=clock_timestamp()
    WHERE id=row_data.id RETURNING * INTO row_data;
  RETURN jsonb_build_object('id',row_data.id,'state',row_data.state);
 ELSIF p_action='close' THEN
  IF p_key IS NULL OR length(p_key)>150 THEN RAISE EXCEPTION 'Missing maintenance key' USING ERRCODE='22023'; END IF;
  UPDATE sparks_runtime.maintenance_incidents SET actual_end_at=clock_timestamp(),updated_at=clock_timestamp()
    WHERE source='dashboard' AND incident_key=p_key AND state='scheduled' AND actual_end_at IS NULL
    RETURNING * INTO row_data;
  IF row_data.id IS NULL THEN
    SELECT * INTO row_data FROM sparks_runtime.maintenance_incidents WHERE source='dashboard' AND incident_key=p_key;
  END IF;
  IF row_data.id IS NULL THEN RAISE EXCEPTION 'Maintenance incident not registered' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('id',row_data.id,'state',row_data.state,'actualEndAt',row_data.actual_end_at);
 END IF;
 RAISE EXCEPTION 'Unsupported compensation action' USING ERRCODE='22023';
END;
$$;
REVOKE ALL ON FUNCTION public.qa_sparks_maintenance_compensation_v1(text,text,timestamptz,timestamptz,boolean)
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.qa_sparks_maintenance_compensation_v1(text,text,timestamptz,timestamptz,boolean)
 TO authenticated;
COMMIT;
