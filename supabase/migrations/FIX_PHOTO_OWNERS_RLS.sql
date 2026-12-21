-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — Fix photo_owners RLS so all room members can read it
-- Without this, each contestant only sees their OWN rows in photo_owners,
-- so the score computation in ResultsPage thinks they are the winner.
-- ═══════════════════════════════════════════════════════════════════════════

-- Allow room members to read photo_owners for photos in their room
DROP POLICY IF EXISTS "photo_owners: room members can read" ON public.photo_owners;
CREATE POLICY "photo_owners: room members can read" ON public.photo_owners
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.photos p
      WHERE p.id = photo_id
        AND public.is_room_member(p.room_id)
    )
  );

-- Verify
SELECT policyname, cmd FROM pg_policies
WHERE tablename = 'photo_owners'
ORDER BY policyname;
