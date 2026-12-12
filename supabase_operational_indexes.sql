BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Match existing usable indexes by their leading column, including indexes with a different name.
DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT * FROM (VALUES
      ('bookings', 'assigned_nurse_id', 'idx_bookings_assigned_nurse', '', NULL),
      ('bookings', 'referring_nurse_id', 'idx_bookings_referring_nurse', '', NULL),
      ('bookings', 'service_id', 'idx_bookings_service', '', NULL),
      ('leads', 'nurse_id', 'idx_leads_nurse', '', NULL),
      ('leads', 'assigned_nurse_id', 'idx_leads_assigned_nurse', '', NULL),
      ('leads', 'service_id', 'idx_leads_service', '', NULL),
      ('bookings', 'created_at', 'idx_bookings_created_at', ' DESC', 0),
      ('leads', 'submitted_at', 'idx_leads_submitted_at', ' DESC', 0),
      ('consultations', 'requested_at', 'idx_consultations_requested_at', ' DESC', 0),
      ('audit_logs', 'created_at', 'idx_audit_logs_created_at', ' DESC', 0),
      ('nurses', 'created_at', 'idx_nurses_created_at', ' DESC NULLS LAST', 1)
    ) AS targets(table_name, column_name, index_name, sort_sql, sort_option)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_index AS idx
      JOIN pg_class AS index_relation ON index_relation.oid = idx.indexrelid
      JOIN pg_am AS index_method ON index_method.oid = index_relation.relam
      JOIN pg_attribute AS column_info ON column_info.attrelid = idx.indrelid
        AND column_info.attnum = idx.indkey[0]
      WHERE idx.indrelid = format('public.%I', target.table_name)::regclass
        AND column_info.attname = target.column_name
        AND index_method.amname = 'btree'
        AND idx.indisvalid AND idx.indisready AND idx.indislive
        AND idx.indpred IS NULL
        -- A B-tree can scan in either direction. Reversing flips both option bits.
        AND (target.sort_option IS NULL OR idx.indoption[0] IN (target.sort_option, 3 - target.sort_option))
    ) THEN
      EXECUTE format('CREATE INDEX %I ON public.%I (%I%s)',
        target.index_name, target.table_name, target.column_name, target.sort_sql);
    END IF;
  END LOOP;
END;
$$;

COMMIT;

-- This SELECT can also run on its own to inspect live indexes and RLS without making changes.
SELECT
  table_relation.relname AS table_name,
  table_relation.relrowsecurity AS rls_enabled,
  index_relation.relname AS index_name,
  idx.indisvalid AND idx.indisready AND idx.indislive AS index_usable,
  pg_get_indexdef(idx.indexrelid) AS index_definition
FROM pg_class AS table_relation
JOIN pg_namespace AS table_schema ON table_schema.oid = table_relation.relnamespace
LEFT JOIN pg_index AS idx ON idx.indrelid = table_relation.oid
LEFT JOIN pg_class AS index_relation ON index_relation.oid = idx.indexrelid
WHERE table_schema.nspname = 'public'
  AND table_relation.relname IN ('bookings', 'leads', 'consultations', 'nurses', 'nurse_earnings_history', 'app_users', 'audit_logs')
ORDER BY table_relation.relname, index_relation.relname;
