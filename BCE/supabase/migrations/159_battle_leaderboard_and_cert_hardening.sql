-- ============================================================================
-- Migration 159: Live Battle Leaderboard Exclusion & Certificate Uniqueness
-- Safe, idempotent migration:
-- 1. Updates finalize_coding_battle() to exclude the Battle Creator/Host,
--    flagged participants, and disqualified participants from competitive
--    rankings (calc_rank = NULL, eligible_for_certificate = FALSE, NONE tier)
--    so clean non-creator contestants cleanly occupy Top 3 podium ranks 1..3.
-- 2. Keeps host audit telemetry intact in coding_battle_participants while
--    storing strictly competitive ranked entries in coding_battle_final_standings.
-- 3. Adds unique partial index for sheet certificates (user_id, sheet_id) to
--    prevent duplicate certificate rows under concurrent downloads without
--    weakening strict RLS on public.certificates.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.finalize_coding_battle(
  p_battle_id uuid,
  p_force_timeout boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

  -- Compute deterministic per-problem & per-participant competitive standings
  -- Creator/Host, flagged, and disqualified entries retain raw telemetry/scores
  -- in coding_battle_participants but receive rank = NULL and NONE cert tier.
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
      COUNT(*) FILTER (
        WHERE fa.first_ac_at IS NOT NULL
          AND p.created_at < fa.first_ac_at
          AND p.status NOT IN ('ACCEPTED', 'COMPILATION_ERROR', 'SYSTEM_ERROR')
      ) AS wrong_before_ac,
      COUNT(*) FILTER (
        WHERE p.status NOT IN ('COMPILATION_ERROR', 'SYSTEM_ERROR')
      ) AS valid_attempts
    FROM pre_deadline_subs p
    LEFT JOIN first_ac fa ON fa.student_id = p.student_id AND fa.problem_id = p.problem_id
    GROUP BY p.student_id, p.problem_id, fa.first_ac_at
  ),
  per_student AS (
    SELECT
      part.student_id,
      part.joined_at,
      part.is_flagged,
      (
        part.student_id = v_battle.created_by
        OR COALESCE(part.participation_role, 'PARTICIPANT') = 'CREATOR_PARTICIPANT'
        OR COALESCE(part.is_flagged, FALSE) = TRUE
        OR EXISTS (
          SELECT 1
          FROM unnest(COALESCE(part.suspicious_log, ARRAY[]::text[])) AS log_entry
          WHERE log_entry ILIKE '%[DISQUALIFIED]%'
        )
      ) AS is_excluded,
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
    GROUP BY part.student_id, part.joined_at, part.is_flagged, part.participation_role, part.suspicious_log
  ),
  ranked AS (
    SELECT
      ps.*,
      CASE
        WHEN ps.is_excluded THEN NULL
        ELSE ROW_NUMBER() OVER (
          PARTITION BY ps.is_excluded
          ORDER BY
            CASE WHEN v_battle.scoring_mode = 'ICPC' THEN ps.calc_solved ELSE ps.calc_score END DESC,
            ps.calc_solved DESC,
            ps.calc_penalty ASC,
            ps.calc_last_ac ASC NULLS LAST,
            ps.calc_first_ac ASC NULLS LAST,
            ps.joined_at ASC,
            ps.student_id ASC
        )::INTEGER
      END AS calc_rank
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
    eligible_for_certificate = (NOT r.is_excluded AND r.calc_solved > 0),
    certificate_tier = CASE
      WHEN r.is_excluded OR r.calc_solved <= 0 THEN 'NONE'
      WHEN r.calc_rank BETWEEN 1 AND 3 THEN 'WINNER'
      ELSE 'PARTICIPATION'
    END
  FROM ranked r
  WHERE bp.battle_id = p_battle_id
    AND bp.student_id = r.student_id;

  -- Remove any excluded rows from this battle's final snapshot before inserting ranked entries
  DELETE FROM public.coding_battle_final_standings cfs
  WHERE cfs.battle_id = p_battle_id
    AND EXISTS (
      SELECT 1
      FROM public.coding_battle_participants bp
      WHERE bp.battle_id = p_battle_id
        AND bp.student_id = cfs.student_id
        AND (
          bp.rank IS NULL
          OR bp.student_id = v_battle.created_by
          OR COALESCE(bp.participation_role, 'PARTICIPANT') = 'CREATOR_PARTICIPANT'
          OR COALESCE(bp.is_flagged, FALSE) = TRUE
          OR EXISTS (
            SELECT 1
            FROM unnest(COALESCE(bp.suspicious_log, ARRAY[]::text[])) AS log_entry
            WHERE log_entry ILIKE '%[DISQUALIFIED]%'
          )
        )
    );

  -- Persist immutable competitive standings snapshot idempotently (ranks >= 1 only)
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
    bp.rank,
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
    AND bp.rank IS NOT NULL
    AND bp.rank >= 1
    AND bp.student_id <> v_battle.created_by
    AND COALESCE(bp.participation_role, 'PARTICIPANT') <> 'CREATOR_PARTICIPANT'
    AND COALESCE(bp.is_flagged, FALSE) = FALSE
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(COALESCE(bp.suspicious_log, ARRAY[]::text[])) AS log_entry
      WHERE log_entry ILIKE '%[DISQUALIFIED]%'
    )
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
$function$;

-- Certificate uniqueness hardening (battle + sheet partial unique indexes)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'certificates' AND column_name = 'battle_id'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_battle_user_unique
      ON public.certificates(user_id, battle_id)
      WHERE battle_id IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'certificates' AND column_name = 'sheet_id'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_sheet_user_unique
      ON public.certificates(user_id, sheet_id)
      WHERE sheet_id IS NOT NULL;
  END IF;
END $$;

