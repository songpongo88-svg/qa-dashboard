-- READ-ONLY failover release audit. Never changes privileges or data.
WITH target(table_name) AS (
  VALUES ('qa_evaluations'),('qa_user_profiles'),('qa_role_definitions'),
         ('qa_role_permissions'),('qa_system_settings'),('usage_logs')
)
SELECT t.table_name,
       c.oid IS NOT NULL AS exists_in_public,
       c.relrowsecurity AS rls_enabled,
       CASE WHEN c.oid IS NULL THEN 'BLOCKED_MISSING_TABLE'
            WHEN NOT c.relrowsecurity THEN 'BLOCKED_RLS_DISABLED'
            WHEN EXISTS (
              SELECT 1
              FROM (VALUES ('anon'),('authenticated')) roles(role_name)
              CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),
                ('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) privileges(privilege_name)
              WHERE has_table_privilege(roles.role_name,c.oid,privileges.privilege_name)
            ) THEN 'BLOCKED_DIRECT_CLIENT'
            ELSE 'GRANTS_LOCKED_DOWN'
       END AS release_status
FROM target t LEFT JOIN pg_class c ON c.relname=t.table_name
  AND c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
ORDER BY t.table_name;

SELECT tablename,policyname,cmd,roles,qual,with_check
FROM pg_policies
WHERE schemaname='public' AND tablename IN
  ('qa_evaluations','qa_user_profiles','qa_role_definitions',
   'qa_role_permissions','qa_system_settings','usage_logs')
ORDER BY tablename,policyname;

SELECT p.proname AS rpc_name,
       pg_get_function_identity_arguments(p.oid) AS rpc_arguments,
       p.prosecdef AS security_definer,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       CASE
         WHEN p.prosecdef AND has_function_privilege('anon',p.oid,'EXECUTE')
           THEN 'REVIEW_ANONYMOUS_DEFINER'
         WHEN p.prosecdef AND has_function_privilege('authenticated',p.oid,'EXECUTE')
           THEN 'REVIEW_AUTHENTICATED_DEFINER'
         ELSE 'NO_EXPOSED_DEFINER_ACCESS'
       END AS release_review
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef
  AND (p.proname LIKE 'qa_%' OR p.proname LIKE 'sparks_%')
ORDER BY release_review,p.proname;
