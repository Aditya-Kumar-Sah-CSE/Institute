-- Migration 157: Debuggerzz Live Battle Competitive Upgrade, Security Hardening & Scalability

-- ============================================================================
-- 1. Battle Configuration & Lifecycle Columns (`coding_battles`)
-- ============================================================================
ALTER TABLE public.coding_battles
  DROP CONSTRAINT IF EXISTS coding_battles_status_check;

ALTER TABLE public.coding_battles
  ADD CONSTRAINT coding_battles_status_check
  CHECK (status IN ('DRAFT', 'LOBBY', 'SCHEDULED', 'LIVE', 'FINALIZING', 'COMPLETED', 'CANCELLED'));

ALTER TABLE public.coding_battles
  ADD COLUMN IF NOT EXISTS organizer_name TEXT,
  ADD COLUMN IF NOT EXISTS organizer_logo TEXT,
  ADD COLUMN IF NOT EXISTS instructor_name TEXT,
  ADD COLUMN IF NOT EXISTS instructor_designation TEXT,
  ADD COLUMN IF NOT EXISTS instructor_signature TEXT,
  ADD COLUMN IF NOT EXISTS host_mode TEXT NOT NULL DEFAULT 'SPECTATOR'
    CHECK (host_mode IN ('SPECTATOR', 'PARTICIPANT')),
  ADD COLUMN IF NOT EXISTS scoring_mode TEXT NOT NULL DEFAULT 'POINTS'
    CHECK (scoring_mode IN ('POINTS', 'ICPC')),
  ADD COLUMN IF NOT EXISTS icpc_penalty_minutes INTEGER NOT NULL DEFAULT 20
    CHECK (icpc_penalty_minutes >= 0 AND icpc_penalty_minutes <= 120),
  ADD COLUMN IF NOT EXISTS finalizing_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS anti_cheat_config JSONB NOT NULL DEFAULT jsonb_build_object(
    'anti_cheat_enabled', true,
    'block_external_paste', true,
    'track_tab_switches', true,
    'tab_switch_threshold', 3,
    'disable_ai_assistant', true,
    'fullscreen_required', false,
    'enable_warnings', true
  );

-- Backfill finalized_at for already-completed historical battles so existing verified battles remain visible
UPDATE public.coding_battles
SET finalized_at = COALESCE(finalized_at, end_time, NOW())
WHERE status = 'COMPLETED'
  AND finalized_at IS NULL;

-- ============================================================================
-- 2. Explicit Authorized Battle Administrators (`coding_battle_admins`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.coding_battle_admins (
  battle_id UUID NOT NULL REFERENCES public.coding_battles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (battle_id, user_id)
);

ALTER TABLE public.coding_battle_admins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.code_arena_is_battle_creator(battle_uuid UUID, user_uuid UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.coding_battles b
    WHERE b.id = battle_uuid
      AND b.created_by = user_uuid
  );
$$;

REVOKE ALL ON FUNCTION public.code_arena_is_battle_creator(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.code_arena_is_battle_creator(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.code_arena_is_battle_host_or_admin(p_battle_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.coding_battles b
    WHERE b.id = p_battle_id
      AND b.created_by = auth.uid()
  )
  OR EXISTS (
    SELECT 1
    FROM public.coding_battle_admins a
    WHERE a.battle_id = p_battle_id
      AND a.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.code_arena_is_battle_host_or_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.code_arena_is_battle_host_or_admin(UUID) TO authenticated;

DROP POLICY IF EXISTS "Battle creators and explicit admins view admin roster" ON public.coding_battle_admins;
CREATE POLICY "Battle creators and explicit admins view admin roster"
  ON public.coding_battle_admins FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.code_arena_is_battle_creator(battle_id, auth.uid())
  );

DROP POLICY IF EXISTS "Battle creators manage explicit battle admins" ON public.coding_battle_admins;
CREATE POLICY "Battle creators manage explicit battle admins"
  ON public.coding_battle_admins FOR ALL
  USING (public.code_arena_is_battle_creator(battle_id, auth.uid()))
  WITH CHECK (public.code_arena_is_battle_creator(battle_id, auth.uid()));

-- ============================================================================
-- 3. Participant Competitive Metrics & Eligibility (`coding_battle_participants`)
-- ============================================================================
ALTER TABLE public.coding_battle_participants
  ADD COLUMN IF NOT EXISTS suspicious_paste_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tab_switch_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS focus_loss_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS devtools_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS suspicious_log TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS solved_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attempts_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pending_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS first_score_achieved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS problem_stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS eligible_for_certificate BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS certificate_tier TEXT NOT NULL DEFAULT 'NONE'
    CHECK (certificate_tier IN ('NONE', 'PARTICIPATION', 'WINNER')),
  ADD COLUMN IF NOT EXISTS participation_role TEXT NOT NULL DEFAULT 'PARTICIPANT'
    CHECK (participation_role IN ('PARTICIPANT', 'CREATOR_PARTICIPANT'));

-- Guard against direct client-side score/eligibility/flag tampering via Supabase REST API
CREATE OR REPLACE FUNCTION public.protect_coding_battle_participant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow server-side service role calls (auth.uid() IS NULL) and explicit battle hosts/admins
  IF auth.uid() IS NULL OR public.code_arena_is_battle_host_or_admin(NEW.battle_id) THEN
    RETURN NEW;
  END IF;

  -- Prevent participants from mutating authoritative ranking, anti-cheat, or certificate fields directly
  IF NEW.score IS DISTINCT FROM OLD.score
     OR NEW.rank IS DISTINCT FROM OLD.rank
     OR NEW.solved_count IS DISTINCT FROM OLD.solved_count
     OR NEW.penalty_minutes IS DISTINCT FROM OLD.penalty_minutes
     OR NEW.attempts_count IS DISTINCT FROM OLD.attempts_count
     OR NEW.pending_count IS DISTINCT FROM OLD.pending_count
     OR NEW.first_score_achieved_at IS DISTINCT FROM OLD.first_score_achieved_at
     OR NEW.last_accepted_at IS DISTINCT FROM OLD.last_accepted_at
     OR NEW.problem_stats IS DISTINCT FROM OLD.problem_stats
     OR NEW.finished_at IS DISTINCT FROM OLD.finished_at
     OR NEW.is_flagged IS DISTINCT FROM OLD.is_flagged
     OR NEW.eligible_for_certificate IS DISTINCT FROM OLD.eligible_for_certificate
     OR NEW.certificate_tier IS DISTINCT FROM OLD.certificate_tier
     OR NEW.suspicious_paste_count IS DISTINCT FROM OLD.suspicious_paste_count
     OR NEW.tab_switch_count IS DISTINCT FROM OLD.tab_switch_count
     OR NEW.focus_loss_count IS DISTINCT FROM OLD.focus_loss_count
     OR NEW.devtools_count IS DISTINCT FROM OLD.devtools_count
     OR NEW.suspicious_log IS DISTINCT FROM OLD.suspicious_log THEN
    RAISE EXCEPTION 'Insufficient privilege to mutate protected participant competitive fields';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_coding_battle_participant_integrity ON public.coding_battle_participants;
CREATE TRIGGER trg_protect_coding_battle_participant_integrity
  BEFORE UPDATE ON public.coding_battle_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_coding_battle_participant_integrity();

-- ============================================================================
-- 4. Immutable Final Standings Table (`coding_battle_final_standings`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.coding_battle_final_standings (
  battle_id UUID NOT NULL REFERENCES public.coding_battles(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  score INTEGER NOT NULL DEFAULT 0,
  solved_count INTEGER NOT NULL DEFAULT 0,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  penalty_minutes INTEGER NOT NULL DEFAULT 0,
  first_score_achieved_at TIMESTAMPTZ,
  last_accepted_at TIMESTAMPTZ,
  problem_stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  eligible_for_certificate BOOLEAN NOT NULL DEFAULT FALSE,
  certificate_tier TEXT NOT NULL DEFAULT 'NONE'
    CHECK (certificate_tier IN ('NONE', 'PARTICIPATION', 'WINNER')),
  finalized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (battle_id, student_id)
);

ALTER TABLE public.coding_battle_final_standings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Final battle standings readable only after completion or by host" ON public.coding_battle_final_standings;
CREATE POLICY "Final battle standings readable only after completion or by host"
  ON public.coding_battle_final_standings FOR SELECT
  USING (
    public.code_arena_is_battle_host_or_admin(battle_id)
    OR EXISTS (
      SELECT 1
      FROM public.coding_battles b
      WHERE b.id = battle_id
        AND b.status = 'COMPLETED'
        AND b.finalized_at IS NOT NULL
    )
  );

-- ============================================================================
-- 5. Certificate Security & Tier Classification (`certificates`)
-- ============================================================================
-- Ensure prerequisite columns from Migrations 105/106/107 exist before creating indexes or RPCs
ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS battle_id UUID REFERENCES public.coding_battles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS certificate_code TEXT,
  ADD COLUMN IF NOT EXISTS accuracy NUMERIC DEFAULT 100,
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS signature_type TEXT NOT NULL DEFAULT 'default',
  ADD COLUMN IF NOT EXISTS signature_name TEXT DEFAULT 'Aditya Kumar Sah',
  ADD COLUMN IF NOT EXISTS signature_designation TEXT DEFAULT 'The Developer & The Coder',
  ADD COLUMN IF NOT EXISTS signature_image_url TEXT,
  ADD COLUMN IF NOT EXISTS instructor_signature TEXT,
  ADD COLUMN IF NOT EXISTS organizer_logo TEXT,
  ADD COLUMN IF NOT EXISTS certificate_type TEXT NOT NULL DEFAULT 'PARTICIPATION'
    CHECK (certificate_type IN ('PARTICIPATION', 'WINNER', 'COURSE', 'SHEET')),
  ADD COLUMN IF NOT EXISTS achievement_tier TEXT NOT NULL DEFAULT 'PARTICIPANT'
    CHECK (achievement_tier IN ('RANK_1', 'RANK_2', 'RANK_3', 'WINNER', 'PARTICIPANT')),
  ADD COLUMN IF NOT EXISTS is_winner BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'coding_sheets'
  ) THEN
    ALTER TABLE public.certificates
      ADD COLUMN IF NOT EXISTS sheet_id UUID REFERENCES public.coding_sheets(id) ON DELETE CASCADE;
  ELSE
    ALTER TABLE public.certificates
      ADD COLUMN IF NOT EXISTS sheet_id UUID;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_battle_user_unique
  ON public.certificates(user_id, battle_id)
  WHERE battle_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_code_unique
  ON public.certificates(certificate_code)
  WHERE certificate_code IS NOT NULL;

-- ============================================================================
-- 6. Tightened Row-Level Security Policies
-- ============================================================================

-- 6a. Certificates: revoke broad public SELECT USING (true) from Migration 106
DROP POLICY IF EXISTS "Anyone can view certificates" ON public.certificates;
DROP POLICY IF EXISTS "Users can view their own certificates" ON public.certificates;
DROP POLICY IF EXISTS "Instructors and admins can view all certificates" ON public.certificates;
DROP POLICY IF EXISTS "Battle hosts and instructors view relevant certificates" ON public.certificates;

CREATE POLICY "Users can view their own certificates"
  ON public.certificates FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Battle hosts and instructors view relevant certificates"
  ON public.certificates FOR SELECT
  USING (
    (battle_id IS NOT NULL AND public.code_arena_is_battle_host_or_admin(battle_id))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND LOWER(COALESCE(p.role, '')) IN ('super_admin', 'superadmin', 'admin', 'developer')
    )
  );

-- 6b. Coding Submissions: keep practice/sheet public stats working, lock battle submissions during active battles
DROP POLICY IF EXISTS "Code Arena students view own submissions" ON public.coding_submissions;
DROP POLICY IF EXISTS "Code Arena submissions scoped safely" ON public.coding_submissions;
CREATE POLICY "Code Arena submissions scoped safely"
  ON public.coding_submissions FOR SELECT
  USING (
    battle_id IS NULL
    OR student_id = auth.uid()
    OR public.code_arena_is_battle_host_or_admin(battle_id)
    OR EXISTS (
      SELECT 1
      FROM public.coding_battles b
      WHERE b.id = coding_submissions.battle_id
        AND b.status = 'COMPLETED'
        AND b.finalized_at IS NOT NULL
    )
  );

-- 6c. Battle Participants: hide live roster/scores/violation logs from competing participants until COMPLETED
DROP POLICY IF EXISTS "Code Arena participants view battle roster" ON public.coding_battle_participants;
DROP POLICY IF EXISTS "Code Arena participants view roster safely" ON public.coding_battle_participants;
CREATE POLICY "Code Arena participants view roster safely"
  ON public.coding_battle_participants FOR SELECT
  USING (
    student_id = auth.uid()
    OR public.code_arena_is_battle_host_or_admin(battle_id)
    OR EXISTS (
      SELECT 1
      FROM public.coding_battles b
      WHERE b.id = coding_battle_participants.battle_id
        AND b.status = 'COMPLETED'
    )
  );

-- ============================================================================
-- 7. Composite Hot-Path Indexes (50-100 Simultaneous Students)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_coding_battles_status_times
  ON public.coding_battles(status, start_time, end_time);

CREATE INDEX IF NOT EXISTS idx_coding_submissions_battle_student_created
  ON public.coding_submissions(battle_id, student_id, created_at ASC)
  WHERE battle_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_coding_submissions_battle_pending
  ON public.coding_submissions(battle_id, status, created_at ASC)
  WHERE battle_id IS NOT NULL AND status IN ('QUEUED', 'RUNNING');

CREATE INDEX IF NOT EXISTS idx_coding_submissions_battle_problem_status
  ON public.coding_submissions(battle_id, problem_id, status)
  WHERE battle_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_coding_battle_participants_leaderboard
  ON public.coding_battle_participants(battle_id, score DESC, solved_count DESC, penalty_minutes ASC, joined_at ASC);

CREATE INDEX IF NOT EXISTS idx_coding_battle_participants_student_battle
  ON public.coding_battle_participants(student_id, battle_id);

CREATE INDEX IF NOT EXISTS idx_coding_problem_test_cases_problem_hidden
  ON public.coding_problem_test_cases(problem_id, is_hidden, order_index);

-- ============================================================================
-- 8. Atomic Anti-Cheat Telemetry RPC (`report_coding_battle_activity`)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.report_coding_battle_activity(
  p_battle_id UUID,
  p_student_id UUID,
  p_event_type TEXT,
  p_log_entry TEXT DEFAULT NULL,
  p_flag_threshold INTEGER DEFAULT 5
)
RETURNS TABLE (
  suspicious_paste_count INTEGER,
  tab_switch_count INTEGER,
  focus_loss_count INTEGER,
  devtools_count INTEGER,
  total_violations INTEGER,
  is_flagged BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paste INTEGER;
  v_tab INTEGER;
  v_focus INTEGER;
  v_devtools INTEGER;
  v_total INTEGER;
  v_flagged BOOLEAN;
  v_threshold INTEGER := GREATEST(1, COALESCE(p_flag_threshold, 5));
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_student_id AND NOT public.code_arena_is_battle_host_or_admin(p_battle_id) THEN
    RAISE EXCEPTION 'Unauthorized activity report target';
  END IF;

  UPDATE public.coding_battle_participants bp
  SET
    suspicious_paste_count = COALESCE(bp.suspicious_paste_count, 0) + CASE WHEN p_event_type = 'PASTE' THEN 1 ELSE 0 END,
    tab_switch_count       = COALESCE(bp.tab_switch_count, 0)       + CASE WHEN p_event_type = 'TAB_SWITCH' THEN 1 ELSE 0 END,
    focus_loss_count       = COALESCE(bp.focus_loss_count, 0)       + CASE WHEN p_event_type IN ('FOCUS_LOSS', 'FULLSCREEN_EXIT') THEN 1 ELSE 0 END,
    devtools_count         = COALESCE(bp.devtools_count, 0)         + CASE WHEN p_event_type = 'DEVTOOLS' THEN 1 ELSE 0 END,
    last_activity_at       = NOW(),
    suspicious_log         = CASE
      WHEN p_log_entry IS NULL OR LENGTH(BTRIM(p_log_entry)) = 0 THEN COALESCE(bp.suspicious_log, '{}'::TEXT[])
      ELSE (ARRAY(SELECT e FROM unnest(COALESCE(bp.suspicious_log, '{}'::TEXT[]) || ARRAY[LEFT(p_log_entry, 240)]) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 50))
    END,
    is_flagged = COALESCE(bp.is_flagged, FALSE) OR (
      (COALESCE(bp.suspicious_paste_count, 0) + CASE WHEN p_event_type = 'PASTE' THEN 1 ELSE 0 END)
      + (COALESCE(bp.tab_switch_count, 0)       + CASE WHEN p_event_type = 'TAB_SWITCH' THEN 1 ELSE 0 END)
      + (COALESCE(bp.focus_loss_count, 0)       + CASE WHEN p_event_type IN ('FOCUS_LOSS', 'FULLSCREEN_EXIT') THEN 1 ELSE 0 END)
      + (COALESCE(bp.devtools_count, 0)         + CASE WHEN p_event_type = 'DEVTOOLS' THEN 1 ELSE 0 END)
      >= v_threshold
    )
  WHERE bp.battle_id = p_battle_id
    AND bp.student_id = p_student_id
  RETURNING
    bp.suspicious_paste_count,
    bp.tab_switch_count,
    bp.focus_loss_count,
    bp.devtools_count,
    (bp.suspicious_paste_count + bp.tab_switch_count + bp.focus_loss_count + bp.devtools_count),
    bp.is_flagged
  INTO v_paste, v_tab, v_focus, v_devtools, v_total, v_flagged;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY SELECT v_paste, v_tab, v_focus, v_devtools, v_total, v_flagged;
END;
$$;

REVOKE ALL ON FUNCTION public.report_coding_battle_activity(UUID, UUID, TEXT, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_coding_battle_activity(UUID, UUID, TEXT, TEXT, INTEGER) TO authenticated;

-- ============================================================================
-- 9. Atomic Idempotent Battle Finalization RPC (`finalize_coding_battle`)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.finalize_coding_battle(
  p_battle_id UUID,
  p_force_timeout BOOLEAN DEFAULT FALSE
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_battle public.coding_battles%ROWTYPE;
  v_pending_count INTEGER := 0;
  v_cutoff TIMESTAMPTZ;
  v_start TIMESTAMPTZ;
  v_penalty_per_wrong INTEGER;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('finalize_coding_battle_' || p_battle_id::TEXT));

  SELECT * INTO v_battle
  FROM public.coding_battles
  WHERE id = p_battle_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'NOT_FOUND';
  END IF;

  IF v_battle.status = 'COMPLETED' AND v_battle.finalized_at IS NOT NULL THEN
    RETURN 'ALREADY_FINALIZED';
  END IF;

  v_cutoff := COALESCE(v_battle.end_time, v_now);
  IF v_cutoff > v_now AND v_battle.status <> 'FINALIZING' THEN
    v_cutoff := v_now;
  END IF;
  v_start := COALESCE(v_battle.start_time, v_battle.created_at, v_now);
  v_penalty_per_wrong := COALESCE(v_battle.icpc_penalty_minutes, 20);

  -- Force stale queued/running submissions to SYSTEM_ERROR after 90s FINALIZING timeout (or explicit force)
  IF p_force_timeout OR (
    v_battle.status = 'FINALIZING'
    AND v_battle.finalizing_started_at IS NOT NULL
    AND v_now - v_battle.finalizing_started_at > INTERVAL '90 seconds'
  ) THEN
    UPDATE public.coding_submissions
    SET status = 'SYSTEM_ERROR',
        runtime_output = COALESCE(NULLIF(runtime_output, ''), 'Judging timed out during contest finalization.')
    WHERE battle_id = p_battle_id
      AND created_at <= v_cutoff
      AND status IN ('QUEUED', 'RUNNING');
  END IF;

  SELECT COUNT(*) INTO v_pending_count
  FROM public.coding_submissions
  WHERE battle_id = p_battle_id
    AND created_at <= v_cutoff
    AND status IN ('QUEUED', 'RUNNING');

  IF v_pending_count > 0 THEN
    UPDATE public.coding_battles
    SET status = 'FINALIZING',
        finalizing_started_at = COALESCE(finalizing_started_at, v_now)
    WHERE id = p_battle_id
      AND status <> 'COMPLETED';
    RETURN 'WAITING_FOR_SUBMISSIONS';
  END IF;

  -- Compute deterministic per-problem & per-participant standings
  WITH battle_probs AS (
    SELECT cbp.problem_id, COALESCE(cbp.points, 100) AS problem_points
    FROM public.coding_battle_problems cbp
    WHERE cbp.battle_id = p_battle_id
  ),
  pre_deadline_subs AS (
    SELECT
      s.student_id,
      s.problem_id,
      s.status,
      s.created_at,
      bp.problem_points
    FROM public.coding_submissions s
    JOIN battle_probs bp ON bp.problem_id = s.problem_id
    WHERE s.battle_id = p_battle_id
      AND s.created_at <= v_cutoff
      AND s.status NOT IN ('QUEUED', 'RUNNING')
  ),
  first_ac AS (
    SELECT
      student_id,
      problem_id,
      MIN(created_at) AS first_ac_at
    FROM pre_deadline_subs
    WHERE status = 'ACCEPTED'
    GROUP BY student_id, problem_id
  ),
  per_problem AS (
    SELECT
      p.student_id,
      p.problem_id,
      MAX(p.problem_points) AS points,
      fa.first_ac_at,
      COUNT(*) FILTER (WHERE fa.first_ac_at IS NOT NULL AND p.created_at < fa.first_ac_at AND p.status NOT IN ('ACCEPTED', 'COMPILATION_ERROR', 'SYSTEM_ERROR')) AS wrong_before_ac,
      COUNT(*) FILTER (WHERE p.status NOT IN ('COMPILATION_ERROR', 'SYSTEM_ERROR')) AS valid_attempts
    FROM pre_deadline_subs p
    LEFT JOIN first_ac fa ON fa.student_id = p.student_id AND fa.problem_id = p.problem_id
    GROUP BY p.student_id, p.problem_id, fa.first_ac_at
  ),
  per_student AS (
    SELECT
      part.student_id,
      part.joined_at,
      part.is_flagged,
      COALESCE(SUM(CASE WHEN pp.first_ac_at IS NOT NULL THEN pp.points ELSE 0 END), 0)::INTEGER AS calc_score,
      COUNT(*) FILTER (WHERE pp.first_ac_at IS NOT NULL)::INTEGER AS calc_solved,
      COALESCE(SUM(COALESCE(pp.valid_attempts, 0)), 0)::INTEGER AS calc_attempts,
      COALESCE(SUM(
        CASE
          WHEN pp.first_ac_at IS NULL THEN 0
          WHEN v_battle.scoring_mode = 'ICPC' THEN
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (pp.first_ac_at - v_start)) / 60.0))::INTEGER
            + (COALESCE(pp.wrong_before_ac, 0) * v_penalty_per_wrong)::INTEGER
          ELSE
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (pp.first_ac_at - v_start)) / 60.0))::INTEGER
        END
      ), 0)::INTEGER AS calc_penalty,
      MAX(pp.first_ac_at) AS calc_last_ac,
      MIN(pp.first_ac_at) AS calc_first_ac
    FROM public.coding_battle_participants part
    LEFT JOIN per_problem pp ON pp.student_id = part.student_id
    WHERE part.battle_id = p_battle_id
    GROUP BY part.student_id, part.joined_at, part.is_flagged
  ),
  ranked AS (
    SELECT
      ps.*,
      ROW_NUMBER() OVER (
        ORDER BY
          CASE WHEN v_battle.scoring_mode = 'ICPC' THEN ps.calc_solved ELSE ps.calc_score END DESC,
          ps.calc_solved DESC,
          ps.calc_penalty ASC,
          ps.calc_last_ac ASC NULLS LAST,
          ps.calc_first_ac ASC NULLS LAST,
          ps.joined_at ASC,
          ps.student_id ASC
      )::INTEGER AS calc_rank
    FROM per_student ps
  )
  UPDATE public.coding_battle_participants bp
  SET
    score = r.calc_score,
    solved_count = r.calc_solved,
    attempts_count = r.calc_attempts,
    penalty_minutes = r.calc_penalty,
    pending_count = 0,
    first_score_achieved_at = r.calc_first_ac,
    last_accepted_at = r.calc_last_ac,
    finished_at = COALESCE(r.calc_last_ac, bp.finished_at),
    rank = r.calc_rank,
    eligible_for_certificate = (NOT COALESCE(r.is_flagged, FALSE) AND r.calc_solved > 0),
    certificate_tier = CASE
      WHEN COALESCE(r.is_flagged, FALSE) OR r.calc_solved <= 0 THEN 'NONE'
      WHEN r.calc_rank BETWEEN 1 AND 3 THEN 'WINNER'
      ELSE 'PARTICIPATION'
    END
  FROM ranked r
  WHERE bp.battle_id = p_battle_id
    AND bp.student_id = r.student_id;

  -- Persist immutable standings snapshot idempotently
  INSERT INTO public.coding_battle_final_standings (
    battle_id,
    student_id,
    rank,
    score,
    solved_count,
    attempts_count,
    penalty_minutes,
    first_score_achieved_at,
    last_accepted_at,
    problem_stats,
    is_flagged,
    eligible_for_certificate,
    certificate_tier,
    finalized_at
  )
  SELECT
    bp.battle_id,
    bp.student_id,
    COALESCE(bp.rank, 999999),
    COALESCE(bp.score, 0),
    COALESCE(bp.solved_count, 0),
    COALESCE(bp.attempts_count, 0),
    COALESCE(bp.penalty_minutes, 0),
    bp.first_score_achieved_at,
    bp.last_accepted_at,
    COALESCE(bp.problem_stats, '{}'::jsonb),
    COALESCE(bp.is_flagged, FALSE),
    COALESCE(bp.eligible_for_certificate, FALSE),
    COALESCE(bp.certificate_tier, 'NONE'),
    v_now
  FROM public.coding_battle_participants bp
  WHERE bp.battle_id = p_battle_id
  ON CONFLICT (battle_id, student_id) DO NOTHING;

  UPDATE public.coding_battles
  SET status = 'COMPLETED',
      end_time = CASE
        WHEN start_time IS NOT NULL AND LEAST(COALESCE(end_time, v_now), v_now) <= start_time
          THEN GREATEST(v_now, start_time + INTERVAL '1 second')
        ELSE LEAST(COALESCE(end_time, v_now), v_now)
      END,
      finalized_at = v_now
  WHERE id = p_battle_id;

  RETURN 'FINALIZED';
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_coding_battle(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_coding_battle(UUID, BOOLEAN) TO service_role;

-- ============================================================================
-- 10. Public Verification Lookup RPC (`verify_certificate_by_code`)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.verify_certificate_by_code(p_identifier TEXT)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  certificate_code TEXT,
  issued_at TIMESTAMPTZ,
  course_id UUID,
  battle_id UUID,
  sheet_id UUID,
  course_rank INTEGER,
  total_xp_earned INTEGER,
  accuracy_percentage NUMERIC,
  problems_solved INTEGER,
  certificate_type TEXT,
  achievement_tier TEXT,
  is_winner BOOLEAN,
  recipient_name TEXT,
  course_title TEXT,
  sheet_title TEXT,
  battle_title TEXT,
  battle_status TEXT,
  battle_organizer TEXT,
  battle_organizer_logo TEXT,
  battle_instructor_name TEXT,
  battle_instructor_designation TEXT,
  battle_signature_url TEXT
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.user_id,
    c.certificate_code,
    c.issued_at,
    c.course_id,
    c.battle_id,
    c.sheet_id,
    c.course_rank,
    c.xp_earned,
    COALESCE(c.accuracy, 100)::NUMERIC,
    c.tasks_completed,
    COALESCE(c.certificate_type, CASE WHEN COALESCE(c.course_rank, 999) BETWEEN 1 AND 3 THEN 'WINNER' ELSE 'PARTICIPATION' END),
    COALESCE(c.achievement_tier, CASE
      WHEN c.course_rank = 1 THEN 'RANK_1'
      WHEN c.course_rank = 2 THEN 'RANK_2'
      WHEN c.course_rank = 3 THEN 'RANK_3'
      ELSE 'PARTICIPANT'
    END),
    COALESCE(c.is_winner, COALESCE(c.course_rank, 999) BETWEEN 1 AND 3),
    p.name,
    co.title,
    cs.title,
    cb.title,
    cb.status,
    COALESCE(cb.organizer_name, c.company_name),
    COALESCE(cb.organizer_logo, c.organizer_logo),
    COALESCE(cb.instructor_name, c.signature_name),
    COALESCE(cb.instructor_designation, c.signature_designation),
    COALESCE(cb.instructor_signature, c.signature_image_url, c.instructor_signature)
  FROM public.certificates c
  LEFT JOIN public.profiles p ON p.id = c.user_id
  LEFT JOIN public.courses co ON co.id = c.course_id
  LEFT JOIN public.coding_sheets cs ON cs.id = c.sheet_id
  LEFT JOIN public.coding_battles cb ON cb.id = c.battle_id
  WHERE (
    c.certificate_code = p_identifier
    OR (p_identifier ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND c.id = p_identifier::UUID)
  )
  -- Block unfinalized / non-completed battle certificates from verifying positively
  AND (c.battle_id IS NULL OR (cb.status = 'COMPLETED' AND cb.finalized_at IS NOT NULL))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.verify_certificate_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_certificate_by_code(TEXT) TO anon, authenticated;
