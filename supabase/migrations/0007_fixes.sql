-- ═══════════════════════════════════════════════════════════════════
-- Migration 0007: room creation, join-by-code, profile privilege
--                 escalation, and room-mates' display names
--
-- RUN AFTER:  0001, 0002, FIX_RUN_THIS_IN_SUPABASE.sql
-- Idempotent: safe to run twice.
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. Host can read their own room ───────────────────────────────
-- WHY: the app does INSERT ... then SELECT (RETURNING). The host is not a
-- member yet at that moment, so the "members can read" policy rejects the
-- row and the whole insert fails with an RLS error.
DROP POLICY IF EXISTS "rooms: host can read own" ON public.rooms;
CREATE POLICY "rooms: host can read own" ON public.rooms
  FOR SELECT USING (host_id = auth.uid());

-- ─── 2. Join by code ───────────────────────────────────────────────
-- WHY: a person who is not a member yet cannot read rooms, so the join page
-- could never find the room. This function returns ONLY four harmless fields,
-- and only for a signed-in user who supplies the exact code.
CREATE OR REPLACE FUNCTION public.get_room_by_code(p_code text)
RETURNS TABLE (id uuid, title text, photos_per_member int, status public.room_status)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT r.id, r.title, r.photos_per_member, r.status
    FROM public.rooms r
    WHERE r.code = upper(trim(p_code))
    LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.get_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_room_by_code(text) TO authenticated;

-- ─── 3. Stop users from promoting themselves ───────────────────────
-- WHY: the update policy lets a user edit their own profile row, including
-- is_admin and plan. This trigger lets only admins change those two columns.
-- auth.uid() is NULL in the SQL Editor / service role, so you can still run
-- UPDATE profiles SET is_admin = true ... from the dashboard.
CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.current_user_is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.is_admin OR NEW.plan <> 'free' THEN
        RAISE EXCEPTION 'Only admins can set is_admin or plan';
      END IF;
    ELSIF NEW.is_admin IS DISTINCT FROM OLD.is_admin
       OR NEW.plan     IS DISTINCT FROM OLD.plan THEN
      RAISE EXCEPTION 'Only admins can change is_admin or plan';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_columns ON public.profiles;
CREATE TRIGGER protect_profile_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- ─── 4. Room-mates can read each other's profile ───────────────────
-- WHY: the lobby shows member names, but the profiles policies only allowed
-- reading your own row, so everyone else's name came back empty.
-- DEFINER helper avoids RLS recursion (same pattern as is_room_member).
CREATE OR REPLACE FUNCTION public.shares_room_with(p_user uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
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
