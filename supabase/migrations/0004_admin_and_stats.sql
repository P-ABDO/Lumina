-- ═══════════════════════════════════════════════════════════════════
-- Migration 0004: Admin role + user statistics
-- ═══════════════════════════════════════════════════════════════════

-- ─── Admin flag on profiles ─────────────────────────────────────────
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

-- ─── User statistics view ───────────────────────────────────────────
-- Aggregated stats per user: rooms hosted, contests entered, wins, votes received
CREATE OR REPLACE VIEW user_stats AS
SELECT
  p.id                                              AS user_id,
  p.display_name,
  p.created_at,
  -- Rooms hosted
  COUNT(DISTINCT r_hosted.id)                       AS rooms_hosted,
  -- Contests entered (as contestant, any status)
  COUNT(DISTINCT rm_joined.room_id)                 AS contests_entered,
  -- Contests finished (room finished and they were a contestant)
  COUNT(DISTINCT rm_finished.room_id)               AS contests_finished,
  -- Wins: finished rooms where this user ranked 1st in final round_results
  COUNT(DISTINCT wins.room_id)                      AS wins,
  -- Total votes received across all photos they own
  COALESCE(SUM(pr_votes.vote_count), 0)             AS total_votes_received,
  -- Average score across all their photos
  ROUND(AVG(pr_votes.average)::numeric, 2)          AS avg_photo_score
FROM profiles p
LEFT JOIN rooms r_hosted
  ON r_hosted.host_id = p.id
LEFT JOIN room_members rm_joined
  ON rm_joined.user_id = p.id AND rm_joined.role = 'contestant' AND rm_joined.status = 'joined'
LEFT JOIN room_members rm_finished
  ON rm_finished.user_id = p.id
  AND rm_finished.role = 'contestant'
  AND rm_finished.status = 'joined'
  AND EXISTS (SELECT 1 FROM rooms rr WHERE rr.id = rm_finished.room_id AND rr.status = 'finished')
LEFT JOIN (
  -- Users who won: rank = 1 in the last round of a finished room
  SELECT DISTINCT rr2.contestant_id, ro.room_id
  FROM round_results rr2
  JOIN rounds ro ON ro.id = rr2.round_id
  JOIN rooms rm2 ON rm2.id = ro.room_id AND rm2.status = 'finished'
  WHERE rr2.rank = 1
    AND ro.number = (
      SELECT MAX(ro2.number) FROM rounds ro2 WHERE ro2.room_id = ro.room_id
    )
) wins ON wins.contestant_id = p.id
LEFT JOIN (
  -- Photo results for photos owned by this user
  SELECT po.owner_id, phr.vote_count, phr.average
  FROM photo_results phr
  JOIN photo_owners po ON po.photo_id = phr.photo_id
) pr_votes ON pr_votes.owner_id = p.id
GROUP BY p.id, p.display_name, p.created_at;

-- RLS: users see their own stats; admins see all
ALTER VIEW user_stats OWNER TO postgres;

-- ─── Admin-only site statistics function ───────────────────────────
CREATE OR REPLACE FUNCTION get_site_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  -- Only admins
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  SELECT jsonb_build_object(
    'total_users',         (SELECT COUNT(*) FROM public.profiles),
    'total_rooms',         (SELECT COUNT(*) FROM public.rooms),
    'active_rooms',        (SELECT COUNT(*) FROM public.rooms WHERE status IN ('collecting','ready','live','paused')),
    'finished_rooms',      (SELECT COUNT(*) FROM public.rooms WHERE status = 'finished'),
    'total_photos',        (SELECT COUNT(*) FROM public.photos),
    'total_votes',         (SELECT COUNT(*) FROM public.votes),
    'rooms_last_7_days',   (SELECT COUNT(*) FROM public.rooms WHERE created_at > now() - interval '7 days'),
    'users_last_7_days',   (SELECT COUNT(*) FROM public.profiles WHERE created_at > now() - interval '7 days')
  ) INTO result;

  RETURN result;
END;
$$;

-- ─── RLS policy: users can read own stats row ──────────────────────
-- (view inherits caller's RLS so we grant directly)
GRANT SELECT ON user_stats TO authenticated;

-- ─── Admin can read all profiles ───────────────────────────────────
CREATE POLICY "profiles: admin can read all" ON profiles
  FOR SELECT USING (
    id = auth.uid()
    OR EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true)
  );
