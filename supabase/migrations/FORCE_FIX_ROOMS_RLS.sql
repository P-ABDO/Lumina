-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA / RUYA  — FORCE-FIX ROOMS RLS (run if rooms still return 403)
-- ═══════════════════════════════════════════════════════════════════════════
-- Run this ONLY if CHECK_DATABASE_STATE.sql showed that "rooms: host can insert"
-- is MISSING from the rooms policies list.
-- ═══════════════════════════════════════════════════════════════════════════

-- Drop ALL rooms policies and recreate them cleanly
DROP POLICY IF EXISTS "rooms: host can insert"   ON public.rooms;
DROP POLICY IF EXISTS "rooms: host can update"   ON public.rooms;
DROP POLICY IF EXISTS "rooms: members can read"  ON public.rooms;
DROP POLICY IF EXISTS "rooms: anyone can read"   ON public.rooms;

-- Authenticated users can INSERT a room (host_id must equal their own user ID)
CREATE POLICY "rooms: host can insert" ON public.rooms
  FOR INSERT
  WITH CHECK (auth.uid() = host_id);

-- Only the host can update their room
CREATE POLICY "rooms: host can update" ON public.rooms
  FOR UPDATE
  USING (auth.uid() = host_id);

-- Members of the room can read it (uses DEFINER helper from migration 0002)
CREATE POLICY "rooms: members can read" ON public.rooms
  FOR SELECT
  USING (public.is_room_member(id));

-- ─── Verify ─────────────────────────────────────────────────────────────────
SELECT policyname, cmd FROM pg_policies WHERE tablename = 'rooms' ORDER BY cmd;
-- Should now show: host can insert (INSERT), host can update (UPDATE), members can read (SELECT)
