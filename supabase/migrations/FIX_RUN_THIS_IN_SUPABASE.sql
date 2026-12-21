-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA / RUYA  — ONE-SHOT CUMULATIVE FIX MIGRATION
-- Run this ENTIRE block in Supabase SQL Editor (copy → paste → Run)
-- It is fully idempotent: safe to run again if something fails halfway.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── STEP 1: Admin flag on profiles (from migration 0004) ───────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

-- ─── STEP 2: Drop ALL old conflicting profiles policies ─────────────────────
-- (some may already be gone — DROP IF EXISTS is safe)
DROP POLICY IF EXISTS "profiles: own row"              ON public.profiles;
DROP POLICY IF EXISTS "profiles: admin can read all"   ON public.profiles;
DROP POLICY IF EXISTS "profiles: own row select"       ON public.profiles;
DROP POLICY IF EXISTS "profiles: own row update"       ON public.profiles;
DROP POLICY IF EXISTS "profiles: own row insert"       ON public.profiles;

-- ─── STEP 3: SECURITY DEFINER helper — breaks the 42P17 RLS recursion ───────
-- Runs as the postgres superuser (bypasses RLS) so the admin check
-- does NOT trigger another profiles SELECT policy → no infinite loop.
CREATE OR REPLACE FUNCTION public.current_user_is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT is_admin FROM public.profiles WHERE id = auth.uid() LIMIT 1),
    false
  );
$$;

-- ─── STEP 4: Clean, non-recursive profiles policies ─────────────────────────
CREATE POLICY "profiles: own row select" ON public.profiles
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "profiles: own row update" ON public.profiles
  FOR UPDATE USING (id = auth.uid());

CREATE POLICY "profiles: own row insert" ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

-- Admins see all profiles — uses DEFINER function, no recursion
CREATE POLICY "profiles: admin can read all" ON public.profiles
  FOR SELECT USING (public.current_user_is_admin());

-- ─── STEP 5: Rooms write policies (from migration 0003) ─────────────────────
DROP POLICY IF EXISTS "rooms: host can insert" ON public.rooms;
DROP POLICY IF EXISTS "rooms: host can update" ON public.rooms;

CREATE POLICY "rooms: host can insert" ON public.rooms
  FOR INSERT WITH CHECK (auth.uid() = host_id);

CREATE POLICY "rooms: host can update" ON public.rooms
  FOR UPDATE USING (auth.uid() = host_id);

-- ─── STEP 6: Room-members write policies ────────────────────────────────────
DROP POLICY IF EXISTS "room_members: self can insert"            ON public.room_members;
DROP POLICY IF EXISTS "room_members: self can update own row"    ON public.room_members;
DROP POLICY IF EXISTS "room_members: host can update members"    ON public.room_members;

CREATE POLICY "room_members: self can insert" ON public.room_members
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "room_members: self can update own row" ON public.room_members
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "room_members: host can update members" ON public.room_members
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── STEP 7: Room state policies ────────────────────────────────────────────
DROP POLICY IF EXISTS "room_state: host can insert" ON public.room_state;
DROP POLICY IF EXISTS "room_state: host can update" ON public.room_state;

CREATE POLICY "room_state: host can insert" ON public.room_state
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

CREATE POLICY "room_state: host can update" ON public.room_state
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── STEP 8: Photos / photo_owners / votes policies ─────────────────────────
DROP POLICY IF EXISTS "photos: contestant can insert"          ON public.photos;
DROP POLICY IF EXISTS "photos: owner can delete"               ON public.photos;
DROP POLICY IF EXISTS "photo_owners: contestant can insert"    ON public.photo_owners;
DROP POLICY IF EXISTS "photo_owners: owner can delete"         ON public.photo_owners;
DROP POLICY IF EXISTS "votes: member can insert"               ON public.votes;
DROP POLICY IF EXISTS "votes: voter can update own vote"       ON public.votes;

CREATE POLICY "photos: contestant can insert" ON public.photos
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.room_members
      WHERE room_id = photos.room_id
        AND user_id = auth.uid()
        AND status = 'joined'
        AND role != 'audience'
    )
  );

CREATE POLICY "photos: owner can delete" ON public.photos
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.photo_owners WHERE photo_id = id AND owner_id = auth.uid())
  );

CREATE POLICY "photo_owners: contestant can insert" ON public.photo_owners
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "photo_owners: owner can delete" ON public.photo_owners
  FOR DELETE USING (auth.uid() = owner_id);

CREATE POLICY "votes: member can insert" ON public.votes
  FOR INSERT WITH CHECK (
    auth.uid() = voter_id
    AND EXISTS (
      SELECT 1 FROM public.rounds r
      JOIN public.room_members rm ON rm.room_id = r.room_id
      WHERE r.id = round_id AND rm.user_id = auth.uid() AND rm.status = 'joined'
    )
  );

CREATE POLICY "votes: voter can update own vote" ON public.votes
  FOR UPDATE USING (auth.uid() = voter_id);

-- ─── STEP 9: Auto-create profile trigger on signup ───────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, locale)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      split_part(NEW.email, '@', 1),
      'User'
    ),
    COALESCE(NEW.raw_user_meta_data->>'locale', 'en')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ─── STEP 10: Back-fill missing profiles for existing users ──────────────────
-- (Google OAuth users who signed up before the trigger existed)
INSERT INTO public.profiles (id, display_name, locale)
SELECT
  u.id,
  COALESCE(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(u.email, '@', 1),
    'User'
  ),
  COALESCE(u.raw_user_meta_data->>'locale', 'en')
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

-- ─── STEP 11: User stats view ────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.user_stats AS
SELECT
  p.id                                              AS user_id,
  p.display_name,
  p.created_at,
  COUNT(DISTINCT r_hosted.id)                       AS rooms_hosted,
  COUNT(DISTINCT rm_joined.room_id)                 AS contests_entered,
  COUNT(DISTINCT rm_finished.room_id)               AS contests_finished,
  COUNT(DISTINCT wins.room_id)                      AS wins,
  COALESCE(SUM(pr_votes.vote_count), 0)             AS total_votes_received,
  ROUND(AVG(pr_votes.average)::numeric, 2)          AS avg_photo_score
FROM public.profiles p
LEFT JOIN public.rooms r_hosted
  ON r_hosted.host_id = p.id
LEFT JOIN public.room_members rm_joined
  ON rm_joined.user_id = p.id AND rm_joined.role = 'contestant' AND rm_joined.status = 'joined'
LEFT JOIN public.room_members rm_finished
  ON rm_finished.user_id = p.id
  AND rm_finished.role = 'contestant'
  AND rm_finished.status = 'joined'
  AND EXISTS (SELECT 1 FROM public.rooms rr WHERE rr.id = rm_finished.room_id AND rr.status = 'finished')
LEFT JOIN (
  SELECT DISTINCT rr2.contestant_id, ro.room_id
  FROM public.round_results rr2
  JOIN public.rounds ro ON ro.id = rr2.round_id
  JOIN public.rooms rm2 ON rm2.id = ro.room_id AND rm2.status = 'finished'
  WHERE rr2.rank = 1
    AND ro.number = (SELECT MAX(ro2.number) FROM public.rounds ro2 WHERE ro2.room_id = ro.room_id)
) wins ON wins.contestant_id = p.id
LEFT JOIN (
  SELECT po.owner_id, phr.vote_count, phr.average
  FROM public.photo_results phr
  JOIN public.photo_owners po ON po.photo_id = phr.photo_id
) pr_votes ON pr_votes.owner_id = p.id
GROUP BY p.id, p.display_name, p.created_at;

ALTER VIEW public.user_stats OWNER TO postgres;
GRANT SELECT ON public.user_stats TO authenticated;

-- ─── STEP 12: Admin site-stats function ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_site_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE result jsonb;
BEGIN
  IF NOT (SELECT public.current_user_is_admin()) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;
  SELECT jsonb_build_object(
    'total_users',       (SELECT COUNT(*) FROM public.profiles),
    'total_rooms',       (SELECT COUNT(*) FROM public.rooms),
    'active_rooms',      (SELECT COUNT(*) FROM public.rooms WHERE status IN ('collecting','ready','live','paused')),
    'finished_rooms',    (SELECT COUNT(*) FROM public.rooms WHERE status = 'finished'),
    'total_photos',      (SELECT COUNT(*) FROM public.photos),
    'total_votes',       (SELECT COUNT(*) FROM public.votes),
    'rooms_last_7_days', (SELECT COUNT(*) FROM public.rooms WHERE created_at > now() - interval '7 days'),
    'users_last_7_days', (SELECT COUNT(*) FROM public.profiles WHERE created_at > now() - interval '7 days')
  ) INTO result;
  RETURN result;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- DONE. After running:
-- 1. Assign yourself admin:
--    UPDATE public.profiles SET is_admin = true WHERE id = '<your-user-id>';
-- 2. In Supabase Auth settings:
--    - Disable "Confirm email" (for dev)
--    - Set token refresh rate limit to 1000/hour (Auth > Rate Limits)
-- ═══════════════════════════════════════════════════════════════════════════
