-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA / RUYA  — DIAGNOSTIC + VERIFY PATCH
-- Run in Supabase SQL Editor to check what's currently in the database
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1. What RLS policies exist on rooms? ───────────────────────────────────
SELECT policyname, cmd, qual, with_check
FROM pg_policies
WHERE tablename = 'rooms'
ORDER BY cmd;

-- Expected output should include:
--   "rooms: host can insert"   INSERT   null   (auth.uid() = host_id)
--   "rooms: host can update"   UPDATE   ...
--   "rooms: members can read"  SELECT   ...

-- ─── 2. What RLS policies exist on profiles? ────────────────────────────────
SELECT policyname, cmd
FROM pg_policies
WHERE tablename = 'profiles'
ORDER BY cmd;

-- Expected output should include:
--   "profiles: own row select"      SELECT
--   "profiles: own row update"      UPDATE
--   "profiles: own row insert"      INSERT
--   "profiles: admin can read all"  SELECT
-- Should NOT include:
--   "profiles: own row"  (FOR ALL — this is the old recursive one)

-- ─── 3. Does the DEFINER function exist? ─────────────────────────────────────
SELECT proname, prosecdef FROM pg_proc WHERE proname = 'current_user_is_admin';
-- Should return 1 row with prosecdef = true

-- ─── 4. Does the new-user trigger exist? ─────────────────────────────────────
SELECT tgname FROM pg_trigger WHERE tgname = 'on_auth_user_created';
-- Should return 1 row

-- ─── 5. Are there profiles for all auth users? ───────────────────────────────
SELECT COUNT(*) AS auth_users  FROM auth.users;
SELECT COUNT(*) AS profiles    FROM public.profiles;
-- Both should match (or profiles count is >= auth_users)
