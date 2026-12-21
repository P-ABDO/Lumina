-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — Fix room_members INSERT policy
-- Without this, only the host can insert into room_members.
-- New members joining via code get a silent RLS block.
-- ═══════════════════════════════════════════════════════════════════════════

-- Allow any authenticated user to join a room by inserting their own row
DROP POLICY IF EXISTS "room_members: member can join" ON public.room_members;
CREATE POLICY "room_members: member can join" ON public.room_members
  FOR INSERT WITH CHECK (
    auth.uid() = user_id          -- can only insert yourself
    AND EXISTS (
      SELECT 1 FROM public.rooms
      WHERE id = room_id
        AND status = 'collecting' -- can only join while collecting
    )
  );

-- Allow members to update their own row (for locking photos etc.)
DROP POLICY IF EXISTS "room_members: member can update own" ON public.room_members;
CREATE POLICY "room_members: member can update own" ON public.room_members
  FOR UPDATE USING (auth.uid() = user_id);

-- Verify
SELECT policyname, cmd FROM pg_policies
WHERE tablename = 'room_members'
ORDER BY cmd, policyname;
