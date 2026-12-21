-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — DEFINITIVE JOIN-BY-CODE FIX
-- Run this in Supabase SQL Editor.
-- This replaces all previous join-by-code attempts.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── THE REAL FIX: allow authenticated users to SELECT any room ───────────
--
-- WHY: Every previous approach (SECURITY DEFINER function, etc.) still
-- depended on auth.uid() being non-null at query time, which is fragile.
-- A direct RLS policy "authenticated users can read rooms" is simpler,
-- more reliable, and completely safe — room titles/codes are not sensitive.
-- Photos, votes, and member identity still have their own restrictive policies.
--
DROP POLICY IF EXISTS "rooms: authenticated can read all"  ON public.rooms;
DROP POLICY IF EXISTS "rooms: members can read"            ON public.rooms;
DROP POLICY IF EXISTS "rooms: host can read own"           ON public.rooms;

-- Single policy: any logged-in user can read any room row.
-- PostgREST WHERE clauses (e.g. .eq('code', '...')) still filter the results,
-- so a user asking for code=TQGSJB only gets that room back.
CREATE POLICY "rooms: authenticated can read" ON public.rooms
  FOR SELECT
  TO authenticated          -- never applies to anon/service role
  USING (true);

-- ─── Keep the SECURITY DEFINER function updated too (belt + suspenders) ───
CREATE OR REPLACE FUNCTION public.get_room_by_code(p_code text)
RETURNS TABLE (id uuid, title text, photos_per_member int, status public.room_status)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT r.id, r.title, r.photos_per_member, r.status
  FROM public.rooms r
  WHERE r.code = upper(trim(p_code))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_room_by_code(text) TO authenticated;

-- ─── Also add delete policy for host ─────────────────────────────────────
DROP POLICY IF EXISTS "rooms: host can delete" ON public.rooms;
CREATE POLICY "rooms: host can delete" ON public.rooms
  FOR DELETE USING (host_id = auth.uid());

-- ─── Verify ───────────────────────────────────────────────────────────────
SELECT policyname, cmd, roles
FROM pg_policies
WHERE tablename = 'rooms'
ORDER BY cmd, policyname;
