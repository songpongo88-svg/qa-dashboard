BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';

WITH backup AS (
  SELECT document_path, imported_at, parsed_json -> 'fields' AS fields
  FROM qa_migration_lab.source_documents
  WHERE current_database() = 'qa_dashboard_lab'
    AND source_system IN ('firestore', 'firestore-authoritative-reconcile')
    AND (document_path LIKE 'qa_evaluations/%' OR document_path LIKE 'qa_appeal_events/%')
    AND length(document_path) - length(replace(document_path, '/', '')) = 1
    AND jsonb_typeof(parsed_json -> 'fields') = 'object'
), evaluations AS (
  SELECT jsonb_build_object(
    'id', left(coalesce(nullif(fields #>> '{case_id,stringValue}', ''), split_part(document_path, '/', 2)), 160),
    'agent', left(coalesce(nullif(fields #>> '{agent_name,stringValue}', ''), fields #>> '{target_display_name,stringValue}', ''), 160),
    'month', left(coalesce(
      nullif(fields #>> '{evaluation_month_key,stringValue}', ''),
      substring(fields #>> '{audit_date,stringValue}' FROM '^\d{4}-\d{2}'),
      substring(fields #>> '{submitted_at,stringValue}' FROM '^\d{4}-\d{2}'), ''
    ), 7),
    'score', left(coalesce(fields #>> '{final_score,integerValue}', fields #>> '{final_score,doubleValue}', fields #>> '{final_score,stringValue}'), 16),
    'status', left(coalesce(fields #>> '{grade,stringValue}', ''), 32)
  ) AS item,
  coalesce(nullif(fields #>> '{submitted_at,stringValue}', ''), fields #>> '{submitted_at,timestampValue}', '') AS occurred,
  document_path
  FROM backup
  WHERE document_path LIKE 'qa_evaluations/%'
    AND coalesce(nullif(fields #>> '{deleted_at,stringValue}', ''), fields #>> '{deleted_at,timestampValue}') IS NULL
    AND coalesce(fields #>> '{is_test_case,booleanValue}', 'false') <> 'true'
  ORDER BY occurred DESC, document_path
  LIMIT 10000
), appeals AS (
  SELECT jsonb_build_object(
    'id', left(split_part(document_path, '/', 2), 160),
    'evaluationId', left(coalesce(fields #>> '{case_id,stringValue}', ''), 160),
    'status', left(coalesce(fields #>> '{event_type,stringValue}', ''), 80),
    'at', left(coalesce(fields #>> '{created_at,stringValue}', fields #>> '{created_at,timestampValue}', ''), 48)
  ) AS item,
  coalesce(fields #>> '{created_at,stringValue}', fields #>> '{created_at,timestampValue}', '') AS occurred,
  document_path
  FROM backup
  WHERE document_path LIKE 'qa_appeal_events/%'
  ORDER BY occurred DESC, document_path
  LIMIT 10000
)
SELECT jsonb_build_object(
  'snapshotAt', (SELECT max(imported_at) FROM backup),
  'evaluations', coalesce((SELECT jsonb_agg(item ORDER BY occurred DESC, document_path) FROM evaluations), '[]'::jsonb),
  'appeals', coalesce((SELECT jsonb_agg(item ORDER BY occurred DESC, document_path) FROM appeals), '[]'::jsonb)
);

COMMIT;
