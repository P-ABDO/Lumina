-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — COMPLETE MISSING POLICIES FIX
-- This script adds ALL write policies that may be missing.
-- It is fully idempotent (DROP IF EXISTS before CREATE).
-- Run the entire script in Supabase SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1. rooms ────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "rooms: host can insert" ON public.rooms;
CREATE POLICY "rooms: host can insert" ON public.rooms
  FOR INSERT WITH CHECK (auth.uid() = host_id);

DROP POLICY IF EXISTS "rooms: host can update" ON public.rooms;
CREATE POLICY "rooms: host can update" ON public.rooms
  FOR UPDATE USING (auth.uid() = host_id);

-- ─── 2. room_members ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "room_members: self can insert"            ON public.room_members;
DROP POLICY IF EXISTS "room_members: self can update own row"    ON public.room_members;
DROP POLICY IF EXISTS "room_members: host can update members"    ON public.room_members;

-- Host can add themselves as contestant when creating the room
CREATE POLICY "room_members: self can insert" ON public.room_members
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "room_members: self can update own row" ON public.room_members
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "room_members: host can update members" ON public.room_members
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── 3. room_state ───────────────────────────────────────────────────────────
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

-- ─── 4. photos ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "photos: contestant can insert" ON public.photos;
DROP POLICY IF EXISTS "photos: owner can delete"      ON public.photos;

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

-- ─── 5. photo_owners ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "photo_owners: contestant can insert" ON public.photo_owners;
DROP POLICY IF EXISTS "photo_owners: owner can delete"      ON public.photo_owners;

CREATE POLICY "photo_owners: contestant can insert" ON public.photo_owners
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "photo_owners: owner can delete" ON public.photo_owners
  FOR DELETE USING (auth.uid() = owner_id);

-- ─── 6. votes ────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "votes: member can insert"       ON public.votes;
DROP POLICY IF EXISTS "votes: voter can update own vote" ON public.votes;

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

-- ─── 7. Verify all policies ───────────────────────────────────────────────────
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE tablename IN ('rooms','room_members','room_state','photos','photo_owners','votes','profiles')
ORDER BY tablename, cmd;
