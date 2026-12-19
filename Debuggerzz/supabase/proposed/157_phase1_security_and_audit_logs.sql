-- =============================================================================
-- DRAFT / PROPOSED MIGRATION (DO NOT APPLY WITHOUT BACKUP + EXPLICIT APPROVAL)
-- Target: Phase 1 Security Hardening & Persistent Audit Logging
-- Strictly additive & idempotent: zero DROP/TRUNCATE/user/data mutations.
--
-- Pre-authoring DB audit findings verified via information_schema / pg_policies:
--   1. public.institutions: RLS was DISABLED while anon & authenticated held ALL
--      table grants (SELECT/INSERT/UPDATE/DELETE/TRUNCATE). Code readers
--      (src/lib/tenant/index.ts) query institutions via SSR client; profiles,
--      student_goals, goal_sessions, daily_coding_activity,
--      daily_routine_completions & tenant_landing_* reference institutions(id).
--   2. public.message_deliveries: (message_id uuid, user_id uuid, status text,
--      updated_at timestamptz) had RLS enabled in migration 072 with 0 policies,
--      while anon & authenticated held ALL table grants.
--   3. public.security_audit_logs: Replaces volatile in-memory auditLogsStore;
--      reads match /api/super-admin/audit-logs (super_admin/superadmin only);
--      no authenticated/anon writes or deletes permitted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Harden public.institutions (Grants + RLS preserving active reads)
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.institutions FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.institutions FROM authenticated;

GRANT SELECT ON TABLE public.institutions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.institutions TO authenticated;
GRANT ALL ON TABLE public.institutions TO service_role;

ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  -- Active institutions must remain readable for landing pages, middleware tenant resolution,
  -- and student/instructor/admin profile & goal workflows.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'institutions' AND policyname = 'institutions_public_read_active'
  ) THEN
    CREATE POLICY institutions_public_read_active
      ON public.institutions
      FOR SELECT
      TO anon, authenticated
      USING (COALESCE(is_active, true) = true);
  END IF;

  -- Active super admins may view inactive institutions during provisioning/maintenance.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'institutions' AND policyname = 'institutions_super_admin_read_all'
  ) THEN
    CREATE POLICY institutions_super_admin_read_all
      ON public.institutions
      FOR SELECT
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND lower(p.role) IN ('super_admin', 'superadmin')
            AND COALESCE(p.status, 'active') = 'active'
        )
      );
  END IF;

  -- Only verified active super_admin accounts may create, modify, or delete institutions.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'institutions' AND policyname = 'institutions_super_admin_insert'
  ) THEN
    CREATE POLICY institutions_super_admin_insert
      ON public.institutions
      FOR INSERT
      TO authenticated
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND lower(p.role) IN ('super_admin', 'superadmin')
            AND COALESCE(p.status, 'active') = 'active'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'institutions' AND policyname = 'institutions_super_admin_update'
  ) THEN
    CREATE POLICY institutions_super_admin_update
      ON public.institutions
      FOR UPDATE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND lower(p.role) IN ('super_admin', 'superadmin')
            AND COALESCE(p.status, 'active') = 'active'
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND lower(p.role) IN ('super_admin', 'superadmin')
            AND COALESCE(p.status, 'active') = 'active'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'institutions' AND policyname = 'institutions_super_admin_delete'
  ) THEN
    CREATE POLICY institutions_super_admin_delete
      ON public.institutions
      FOR DELETE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND lower(p.role) IN ('super_admin', 'superadmin')
            AND COALESCE(p.status, 'active') = 'active'
        )
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Harden public.message_deliveries (Ownership isolation + member check)
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.message_deliveries FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.message_deliveries FROM authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.message_deliveries TO authenticated;
GRANT ALL ON TABLE public.message_deliveries TO service_role;

ALTER TABLE public.message_deliveries ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_message_deliveries_user_updated
  ON public.message_deliveries(user_id, updated_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'message_deliveries' AND policyname = 'message_deliveries_select_own'
  ) THEN
    CREATE POLICY message_deliveries_select_own
      ON public.message_deliveries
      FOR SELECT
      TO authenticated
      USING (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'message_deliveries' AND policyname = 'message_deliveries_insert_own'
  ) THEN
    CREATE POLICY message_deliveries_insert_own
      ON public.message_deliveries
      FOR INSERT
      TO authenticated
      WITH CHECK (
        user_id = auth.uid()
        AND EXISTS (
          SELECT 1 FROM public.chat_messages cm
          WHERE cm.id = message_deliveries.message_id
            AND public.is_chat_member(cm.conversation_id, auth.uid())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'message_deliveries' AND policyname = 'message_deliveries_update_own'
  ) THEN
    CREATE POLICY message_deliveries_update_own
      ON public.message_deliveries
      FOR UPDATE
      TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (
        user_id = auth.uid()
        AND EXISTS (
          SELECT 1 FROM public.chat_messages cm
          WHERE cm.id = message_deliveries.message_id
            AND public.is_chat_member(cm.conversation_id, auth.uid())
        )
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Persistent Append-Only public.security_audit_logs
--    Retention & Scaling Policy:
--      - Retain 180 days of hot audit rows in primary storage.
--      - When volume exceeds 500k rows/quarter, partition monthly by created_at
--        or archive expired rows to cold object storage in bounded 5,000-row
--        batches via service_role maintenance job.
--      - Ordinary authenticated users (and PostgREST callers) cannot insert,
--        update, or delete audit records.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  old_value JSONB,
  new_value JSONB,
  ip_address TEXT,
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created_at
  ON public.security_audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_actor
  ON public.security_audit_logs(actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_action_created
  ON public.security_audit_logs(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_request_id
  ON public.security_audit_logs(request_id)
  WHERE request_id IS NOT NULL;

REVOKE ALL ON TABLE public.security_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.security_audit_logs TO authenticated;
GRANT INSERT, SELECT ON TABLE public.security_audit_logs TO service_role;

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'security_audit_logs' AND policyname = 'security_audit_logs_super_admin_read'
  ) THEN
    CREATE POLICY security_audit_logs_super_admin_read
      ON public.security_audit_logs
      FOR SELECT
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid()
            AND lower(p.role) IN ('super_admin', 'superadmin')
            AND COALESCE(p.status, 'active') = 'active'
        )
      );
  END IF;
END $$;
