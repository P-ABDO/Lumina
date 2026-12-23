-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — Automatic Round Advancement When All Members Finish Voting
-- Run this in Supabase SQL Editor. Idempotent (safe to re-run).
--
-- Adds:
--   `try_auto_advance_round(p_round_id uuid)` (SECURITY DEFINER)
--     - Uses a transaction advisory lock so concurrent last votes cannot
--       create duplicate rounds.
--     - Counts expected votes across all joined members (excluding own photos)
--       vs actual cast votes.
--     - If everyone has voted, tallies `photo_results` & `round_results`,
--       eliminates bottom half, and either finishes the room (<=1 qualifier)
--       or creates the next round with shuffled `round_items` and updates
--       `room_state` so all clients advance via Realtime.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.try_auto_advance_round(p_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room_id       uuid;
  v_room_status   public.room_status;
  v_round_num     int;
  v_round_phase   public.round_phase;
  v_expected      int := 0;
  v_actual        int := 0;
  v_total_cont    int := 0;
  v_qualify_n     int := 1;
  v_new_round_id  uuid;
  v_next_num      int;
  v_qual_photos   int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  -- Serialize concurrent calls for the same round
  PERFORM pg_advisory_xact_lock(hashtext(p_round_id::text));

  SELECT r.room_id, r.number, r.phase, ro.status
  INTO v_room_id, v_round_num, v_round_phase, v_room_status
  FROM public.rounds r
  JOIN public.rooms ro ON ro.id = r.room_id
  WHERE r.id = p_round_id;

  IF v_room_id IS NULL THEN
    RETURN jsonb_build_object('advanced', false, 'reason', 'round_not_found');
  END IF;

  IF NOT public.is_room_member(v_room_id) THEN
    RAISE EXCEPTION 'Not a room member';
  END IF;

  IF v_room_status <> 'live' OR v_round_phase <> 'voting' THEN
    RETURN jsonb_build_object('advanced', false, 'reason', 'already_closed');
  END IF;

  -- Expected votes: every joined member rates every round_item they do NOT own
  SELECT COUNT(*)
  INTO v_expected
  FROM public.room_members rm
  CROSS JOIN public.round_items ri
  LEFT JOIN public.photo_owners po ON po.photo_id = ri.photo_id
  WHERE rm.room_id = v_room_id
    AND rm.status = 'joined'
    AND ri.round_id = p_round_id
    AND (po.owner_id IS NULL OR po.owner_id <> rm.user_id);

  -- Actual votes cast by currently joined members for items in this round
  SELECT COUNT(*)
  INTO v_actual
  FROM public.votes v
  JOIN public.round_items ri
    ON ri.round_id = v.round_id
   AND ri.photo_id = v.photo_id
  JOIN public.room_members rm
    ON rm.room_id = v_room_id
   AND rm.user_id = v.voter_id
   AND rm.status = 'joined'
  WHERE v.round_id = p_round_id;

  IF v_expected = 0 OR v_actual < v_expected THEN
    RETURN jsonb_build_object(
      'advanced', false,
      'actual', v_actual,
      'expected', v_expected
    );
  END IF;

  -- ── All members finished voting: tally & advance ─────────────────────────
  UPDATE public.rounds
  SET phase = 'results',
      finished_at = COALESCE(finished_at, now())
  WHERE id = p_round_id;

  INSERT INTO public.photo_results (round_id, photo_id, average, vote_count)
  SELECT
    p_round_id,
    ri.photo_id,
    COALESCE(ROUND(AVG(v.score)::numeric, 3), 0),
    COUNT(v.score)::int
  FROM public.round_items ri
  LEFT JOIN public.votes v
    ON v.round_id = ri.round_id
   AND v.photo_id = ri.photo_id
  WHERE ri.round_id = p_round_id
  GROUP BY ri.photo_id
  ON CONFLICT (round_id, photo_id) DO UPDATE
    SET average    = EXCLUDED.average,
        vote_count = EXCLUDED.vote_count;

  SELECT COUNT(DISTINCT po.owner_id)
  INTO v_total_cont
  FROM public.round_items ri
  JOIN public.photo_owners po ON po.photo_id = ri.photo_id
  JOIN public.room_members rm
    ON rm.room_id = v_room_id
   AND rm.user_id = po.owner_id
   AND rm.status = 'joined'
   AND rm.role <> 'audience'
  WHERE ri.round_id = p_round_id;

  v_qualify_n := GREATEST(1, CEIL(COALESCE(v_total_cont, 1) / 2.0)::int);

  DELETE FROM public.round_results WHERE round_id = p_round_id;

  INSERT INTO public.round_results (round_id, contestant_id, rank, round_average, qualifies)
  WITH contestant_scores AS (
    SELECT
      po.owner_id                                  AS cid,
      COALESCE(ROUND(AVG(v.score)::numeric, 3), 0) AS avg_score,
      COUNT(v.score)                               AS vote_cnt
    FROM public.round_items ri
    JOIN public.photo_owners po ON po.photo_id = ri.photo_id
    JOIN public.room_members rm
      ON rm.room_id = v_room_id
     AND rm.user_id = po.owner_id
     AND rm.status = 'joined'
     AND rm.role <> 'audience'
    LEFT JOIN public.votes v
      ON v.round_id = ri.round_id
     AND v.photo_id = ri.photo_id
    WHERE ri.round_id = p_round_id
    GROUP BY po.owner_id
  ),
  ranked AS (
    SELECT
      cid,
      avg_score,
      ROW_NUMBER() OVER (
        ORDER BY avg_score DESC, vote_cnt DESC, cid ASC
      )::int AS rk
    FROM contestant_scores
  )
  SELECT
    p_round_id,
    cid,
    rk,
    avg_score,
    (rk <= v_qualify_n)
  FROM ranked;

  UPDATE public.room_members rm
  SET out_round = CASE
    WHEN rr.qualifies THEN NULL
    ELSE v_round_num
  END
  FROM public.round_results rr
  WHERE rr.round_id = p_round_id
    AND rm.room_id = v_room_id
    AND rm.user_id = rr.contestant_id;

  -- Check how many contestants qualified
  SELECT COUNT(*)
  INTO v_qualify_n
  FROM public.round_results
  WHERE round_id = p_round_id
    AND qualifies = true;

  IF v_qualify_n <= 1 THEN
    UPDATE public.rooms SET status = 'finished' WHERE id = v_room_id;
    UPDATE public.room_state
    SET phase = 'results', updated_at = now()
    WHERE room_id = v_room_id;

    RETURN jsonb_build_object('advanced', true, 'finished', true);
  END IF;

  -- Count qualifier photos
  SELECT COUNT(*)
  INTO v_qual_photos
  FROM public.round_items ri
  JOIN public.photo_owners po ON po.photo_id = ri.photo_id
  JOIN public.round_results rr
    ON rr.round_id = p_round_id
   AND rr.contestant_id = po.owner_id
   AND rr.qualifies = true
  WHERE ri.round_id = p_round_id;

  IF v_qual_photos = 0 THEN
    UPDATE public.rooms SET status = 'finished' WHERE id = v_room_id;
    UPDATE public.room_state
    SET phase = 'results', updated_at = now()
    WHERE room_id = v_room_id;

    RETURN jsonb_build_object('advanced', true, 'finished', true);
  END IF;

  -- Create next round & insert shuffled qualifier photos
  v_next_num := v_round_num + 1;

  INSERT INTO public.rounds (
    room_id, number, phase, contestants_in, qualifiers_out, started_at
  )
  VALUES (
    v_room_id,
    v_next_num,
    'voting',
    v_qualify_n,
    GREATEST(1, CEIL(v_qualify_n / 2.0)::int),
    now()
  )
  RETURNING id INTO v_new_round_id;

  INSERT INTO public.round_items (round_id, photo_id, position)
  SELECT
    v_new_round_id,
    q.photo_id,
    (ROW_NUMBER() OVER (ORDER BY random()) - 1)::int
  FROM (
    SELECT ri.photo_id
    FROM public.round_items ri
    JOIN public.photo_owners po ON po.photo_id = ri.photo_id
    JOIN public.round_results rr
      ON rr.round_id = p_round_id
     AND rr.contestant_id = po.owner_id
     AND rr.qualifies = true
    WHERE ri.round_id = p_round_id
  ) q;

  UPDATE public.room_state
  SET phase = 'voting',
      round_no = v_next_num,
      item_pos = 0,
      updated_at = now()
  WHERE room_id = v_room_id;

  RETURN jsonb_build_object(
    'advanced', true,
    'finished', false,
    'next_round', v_next_num
  );
END;
$$;

REVOKE ALL ON FUNCTION public.try_auto_advance_round(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.try_auto_advance_round(uuid) TO authenticated;
