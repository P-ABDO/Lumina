-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — CONTEST FLOW RLS FIX
-- Run this in Supabase SQL Editor.
-- Adds all missing INSERT/UPDATE/DELETE policies for the contest flow.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── rounds: host can insert & update ─────────────────────────────────────
DROP POLICY IF EXISTS "rounds: host can insert" ON public.rounds;
CREATE POLICY "rounds: host can insert" ON public.rounds
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

DROP POLICY IF EXISTS "rounds: host can update" ON public.rounds;
CREATE POLICY "rounds: host can update" ON public.rounds
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── round_items: host can insert ─────────────────────────────────────────
DROP POLICY IF EXISTS "round_items: host can insert" ON public.round_items;
CREATE POLICY "round_items: host can insert" ON public.round_items
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.rounds r
      JOIN public.rooms ro ON ro.id = r.room_id
      WHERE r.id = round_id AND ro.host_id = auth.uid()
    )
  );

-- ─── room_state: host can insert & update ─────────────────────────────────
DROP POLICY IF EXISTS "room_state: host can insert" ON public.room_state;
CREATE POLICY "room_state: host can insert" ON public.room_state
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

DROP POLICY IF EXISTS "room_state: host can update" ON public.room_state;
CREATE POLICY "room_state: host can update" ON public.room_state
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── votes: members can insert & update ───────────────────────────────────
DROP POLICY IF EXISTS "votes: member can insert" ON public.votes;
CREATE POLICY "votes: member can insert" ON public.votes
  FOR INSERT WITH CHECK (
    auth.uid() = voter_id
    AND EXISTS (
      SELECT 1 FROM public.rounds r
      WHERE r.id = round_id
        AND public.is_room_member(r.room_id)
    )
  );

DROP POLICY IF EXISTS "votes: voter can update own vote" ON public.votes;
CREATE POLICY "votes: voter can update own vote" ON public.votes
  FOR UPDATE USING (auth.uid() = voter_id);

-- ─── photos: members can read (needed for round_items join) ───────────────
-- Already exists but ensure it's there
DROP POLICY IF EXISTS "photos: members can read" ON public.photos;
CREATE POLICY "photos: members can read" ON public.photos
  FOR SELECT USING (public.is_room_member(room_id));

-- ─── Verify ───────────────────────────────────────────────────────────────
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE tablename IN ('rounds', 'round_items', 'room_state', 'votes')
ORDER BY tablename, cmd;
