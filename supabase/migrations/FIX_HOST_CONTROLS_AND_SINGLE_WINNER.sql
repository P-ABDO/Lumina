-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — Host Member Management + Single Authoritative Winner Fix
-- Run this ENTIRE script in Supabase SQL Editor. Idempotent (safe to re-run).
--
-- Fixes:
--   1. `votes` SELECT RLS previously only let each user see their OWN votes,
--      causing every screen to calculate a DIFFERENT winner! Now all room
--      members can read round votes once a round/room finishes, AND
--      `tally_round_results` computes official scores server-side.
--   2. Adds `host_manage_member(room_id, target_user_id, action)` RPC so the
--      host can remove anyone or turn a contestant into audience at ANY stage
--      (collecting, live, finished), automatically deleting their photos from
--      the contest (photos, photo_owners, round_items, votes, photo_results).
--   3. Adds missing host/member policies for `round_results`, `photo_results`,
--      `photos`, `photo_owners`, `round_items`, and `room_members` read access.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1. Ensure room_members & profiles can be read by all room members ─────
DROP POLICY IF EXISTS "room_members: members can read their room's list" ON public.room_members;
CREATE POLICY "room_members: members can read their room's list" ON public.room_members
  FOR SELECT USING (public.is_room_member(room_id));

CREATE OR REPLACE FUNCTION public.shares_room_with(p_user uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.room_members me
    JOIN public.room_members other ON other.room_id = me.room_id
    WHERE me.user_id    = auth.uid() AND me.status    = 'joined'
      AND other.user_id = p_user     AND other.status = 'joined'
  );
$$;

DROP POLICY IF EXISTS "profiles: room-mates can read" ON public.profiles;
CREATE POLICY "profiles: room-mates can read" ON public.profiles
  FOR SELECT USING (public.shares_room_with(id));

-- ─── 2. Votes SELECT: private while voting, readable after finish ──────────
DROP POLICY IF EXISTS "votes: voter sees own votes"        ON public.votes;
DROP POLICY IF EXISTS "votes: room members after finish"   ON public.votes;

CREATE POLICY "votes: voter sees own votes" ON public.votes
  FOR SELECT USING (voter_id = auth.uid());

CREATE POLICY "votes: room members after finish" ON public.votes
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.rounds r
      JOIN public.rooms rm ON rm.id = r.room_id
      WHERE r.id = round_id
        AND (r.phase = 'results' OR rm.status = 'finished')
        AND public.is_room_member(r.room_id)
    )
  );

-- ─── 3. Host DELETE / INSERT / UPDATE policies for photos & results ────────
DROP POLICY IF EXISTS "photos: host can delete" ON public.photos;
CREATE POLICY "photos: host can delete" ON public.photos
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

DROP POLICY IF EXISTS "round_items: host can delete" ON public.round_items;
CREATE POLICY "round_items: host can delete" ON public.round_items
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM public.rounds r
      JOIN public.rooms ro ON ro.id = r.room_id
      WHERE r.id = round_id AND ro.host_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "round_results: members can read" ON public.round_results;
CREATE POLICY "round_results: members can read" ON public.round_results
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.rounds r
      WHERE r.id = round_id AND public.is_room_member(r.room_id)
    )
  );

DROP POLICY IF EXISTS "photo_results: members can read" ON public.photo_results;
CREATE POLICY "photo_results: members can read" ON public.photo_results
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.rounds r
      WHERE r.id = round_id AND public.is_room_member(r.room_id)
    )
  );

-- ─── 4. Storage delete policy (host or any member cleaning up room photos) ─
DROP POLICY IF EXISTS "photos bucket: authenticated delete" ON storage.objects;
CREATE POLICY "photos bucket: authenticated delete" ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'photos');

-- ─── 5. RPC: Host manages a member at any stage (remove or to_audience) ────
CREATE OR REPLACE FUNCTION public.host_manage_member(
  p_room_id        uuid,
  p_target_user_id uuid,
  p_action         text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_host_id       uuid;
  v_deleted_paths text[];
BEGIN
  IF p_action NOT IN ('remove', 'to_audience') THEN
    RAISE EXCEPTION 'Invalid action: %', p_action;
  END IF;

  SELECT host_id INTO v_host_id
  FROM public.rooms
  WHERE id = p_room_id;

  IF v_host_id IS NULL THEN
    RAISE EXCEPTION 'Room not found';
  END IF;

  IF v_host_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the host can manage members';
  END IF;

  IF p_target_user_id = v_host_id THEN
    RAISE EXCEPTION 'Host cannot remove or demote themselves';
  END IF;

  -- Collect storage paths for the target user's photos in this room
  SELECT COALESCE(array_agg(p.storage_path), ARRAY[]::text[])
  INTO v_deleted_paths
  FROM public.photos p
  JOIN public.photo_owners po ON po.photo_id = p.id
  WHERE p.room_id = p_room_id
    AND po.owner_id = p_target_user_id;

  -- Delete the user's photos in this room (cascades to photo_owners, round_items, votes, photo_results)
  DELETE FROM public.photos p
  USING public.photo_owners po
  WHERE p.id = po.photo_id
    AND p.room_id = p_room_id
    AND po.owner_id = p_target_user_id;

  -- Apply member change
  IF p_action = 'to_audience' THEN
    UPDATE public.room_members
    SET role = 'audience',
        locked = false,
        out_round = NULL
    WHERE room_id = p_room_id
      AND user_id = p_target_user_id;
  ELSIF p_action = 'remove' THEN
    UPDATE public.room_members
    SET status = 'removed',
        locked = false
    WHERE room_id = p_room_id
      AND user_id = p_target_user_id;

    -- Remove any results for this removed member so they don't appear on podiums
    DELETE FROM public.round_results rr
    USING public.rounds r
    WHERE rr.round_id = r.id
      AND r.room_id = p_room_id
      AND rr.contestant_id = p_target_user_id;
  END IF;

  -- If demoted to audience, also clear their round_results for this room
  IF p_action = 'to_audience' THEN
    DELETE FROM public.round_results rr
    USING public.rounds r
    WHERE rr.round_id = r.id
      AND r.room_id = p_room_id
      AND rr.contestant_id = p_target_user_id;
  END IF;

  -- Notify all connected clients via room_state Realtime
  UPDATE public.room_state
  SET updated_at = now()
  WHERE room_id = p_room_id;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_paths', to_jsonb(v_deleted_paths)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.host_manage_member(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.host_manage_member(uuid, uuid, text) TO authenticated;

-- ─── 6. RPC: Server-side authoritative round tally (single source of truth) ─
CREATE OR REPLACE FUNCTION public.tally_round_results(p_round_id uuid)
RETURNS TABLE (
  contestant_id uuid,
  rank          int,
  round_average numeric,
  qualifies     boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room_id     uuid;
  v_host_id     uuid;
  v_round_num   int;
  v_total_cont  int;
  v_qualify_n   int;
BEGIN
  SELECT r.room_id, r.number, ro.host_id
  INTO v_room_id, v_round_num, v_host_id
  FROM public.rounds r
  JOIN public.rooms ro ON ro.id = r.room_id
  WHERE r.id = p_round_id;

  IF v_room_id IS NULL THEN
    RAISE EXCEPTION 'Round not found';
  END IF;

  IF v_host_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the host can tally round results';
  END IF;

  -- Mark round finished
  UPDATE public.rounds
  SET phase = 'results',
      finished_at = COALESCE(finished_at, now())
  WHERE id = p_round_id;

  -- Upsert per-photo averages across ALL votes (contestants + audience)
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

  -- Count active contestants who have items in this round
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

  -- Clear any prior results for this round, then write authoritative ranking
  DELETE FROM public.round_results WHERE round_id = p_round_id;

  INSERT INTO public.round_results (round_id, contestant_id, rank, round_average, qualifies)
  WITH contestant_scores AS (
    SELECT
      po.owner_id                                          AS cid,
      COALESCE(ROUND(AVG(v.score)::numeric, 3), 0)         AS avg_score,
      COUNT(v.score)                                       AS vote_cnt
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

  -- Mark eliminated contestants with out_round
  UPDATE public.room_members rm
  SET out_round = CASE
    WHEN rr.qualifies THEN NULL
    ELSE v_round_num
  END
  FROM public.round_results rr
  WHERE rr.round_id = p_round_id
    AND rm.room_id = v_room_id
    AND rm.user_id = rr.contestant_id;

  RETURN QUERY
  SELECT rr.contestant_id, rr.rank, rr.round_average, rr.qualifies
  FROM public.round_results rr
  WHERE rr.round_id = p_round_id
  ORDER BY rr.rank ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.tally_round_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tally_round_results(uuid) TO authenticated;
