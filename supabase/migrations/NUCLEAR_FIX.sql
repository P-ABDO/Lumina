-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — NUCLEAR FIX (run this in Supabase SQL Editor)
-- Fixes: rooms RLS, profiles RLS, sign-out, everything.
-- This is IDEMPOTENT — safe to run multiple times.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── STEP 0: Confirm the calling role ─────────────────────────────────────
SELECT current_user, session_user;
-- Should return "postgres" for both. If not, you are not in the SQL Editor.

-- ─── STEP 1: Ensure profile exists for every auth user ────────────────────
-- This runs as postgres (superuser), so it bypasses RLS entirely.
INSERT INTO public.profiles (id, display_name, locale)
SELECT
  u.id,
  COALESCE(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(u.email, '@', 1),
    'User'
  ),
  'en'
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

-- ─── STEP 2: Nuke & recreate ALL RLS policies ─────────────────────────────

-- profiles
DROP POLICY IF EXISTS "profiles: own row insert"    ON public.profiles;
DROP POLICY IF EXISTS "profiles: own row select"    ON public.profiles;
DROP POLICY IF EXISTS "profiles: own row update"    ON public.profiles;
DROP POLICY IF EXISTS "profiles: admin can read all" ON public.profiles;
DROP POLICY IF EXISTS "Allow user to read own profile" ON public.profiles;
DROP POLICY IF EXISTS "Allow user to update own profile" ON public.profiles;

CREATE POLICY "profiles: own row select" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY "profiles: own row insert" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

CREATE POLICY "profiles: own row update" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- Allow admin to read all (uses the SECURITY DEFINER function)
CREATE POLICY "profiles: admin can read all" ON public.profiles
  FOR SELECT USING (public.current_user_is_admin());

-- rooms
DROP POLICY IF EXISTS "rooms: host can insert"    ON public.rooms;
DROP POLICY IF EXISTS "rooms: host can update"    ON public.rooms;
DROP POLICY IF EXISTS "rooms: members can read"   ON public.rooms;
DROP POLICY IF EXISTS "rooms: host can delete"    ON public.rooms;

CREATE POLICY "rooms: host can insert" ON public.rooms
  FOR INSERT WITH CHECK (auth.uid() = host_id);

CREATE POLICY "rooms: host can update" ON public.rooms
  FOR UPDATE USING (auth.uid() = host_id);

CREATE POLICY "rooms: host can delete" ON public.rooms
  FOR DELETE USING (auth.uid() = host_id);

CREATE POLICY "rooms: members can read" ON public.rooms
  FOR SELECT USING (public.is_room_member(id));

-- room_members
DROP POLICY IF EXISTS "room_members: self can insert"           ON public.room_members;
DROP POLICY IF EXISTS "room_members: self can update own row"   ON public.room_members;
DROP POLICY IF EXISTS "room_members: host can update members"   ON public.room_members;
DROP POLICY IF EXISTS "room_members: member can read"           ON public.room_members;

CREATE POLICY "room_members: self can insert" ON public.room_members
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "room_members: member can read" ON public.room_members
  FOR SELECT USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

CREATE POLICY "room_members: self can update own row" ON public.room_members
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "room_members: host can update members" ON public.room_members
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- room_state
DROP POLICY IF EXISTS "room_state: host can insert" ON public.room_state;
DROP POLICY IF EXISTS "room_state: host can update" ON public.room_state;
DROP POLICY IF EXISTS "room_state: members can read" ON public.room_state;

CREATE POLICY "room_state: host can insert" ON public.room_state
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

CREATE POLICY "room_state: host can update" ON public.room_state
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

CREATE POLICY "room_state: members can read" ON public.room_state
  FOR SELECT USING (public.is_room_member(room_id));

-- ─── STEP 3: Recreate is_room_member without recursion ────────────────────
CREATE OR REPLACE FUNCTION public.is_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.room_members
    WHERE room_id = p_room_id
      AND user_id = auth.uid()
      AND status = 'joined'
  );
$$;

-- ─── STEP 4: Recreate current_user_is_admin without recursion ─────────────
CREATE OR REPLACE FUNCTION public.current_user_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT is_admin FROM public.profiles WHERE id = auth.uid()),
    false
  );
$$;

-- ─── STEP 5: Ensure on_auth_user_created trigger exists ───────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    'en'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ─── STEP 6: Ensure RLS is ON for all tables ──────────────────────────────
ALTER TABLE public.profiles     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_state   ENABLE ROW LEVEL SECURITY;

-- ─── STEP 7: Verify — should show policies for all tables ─────────────────
SELECT
  schemaname,
  tablename,
  policyname,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE tablename IN ('profiles', 'rooms', 'room_members', 'room_state')
ORDER BY tablename, cmd;

-- ─── STEP 8: Verify profile rows match auth users ─────────────────────────
SELECT
  (SELECT count(*) FROM auth.users)                                   AS auth_users,
  (SELECT count(*) FROM public.profiles)                              AS profiles,
  (SELECT count(*) FROM auth.users u
   WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)) AS users_missing_profile;
-- users_missing_profile should be 0
