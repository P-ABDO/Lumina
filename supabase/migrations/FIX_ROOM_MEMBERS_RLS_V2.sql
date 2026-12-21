-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — Fix room_members RLS (join policy)
-- Replaces the previous policy with one that:
--  • Lets contestants join ONLY during 'collecting'
--  • Lets audience join during 'collecting' OR 'live'
--  • Enforces max_audience capacity (0 = no audience)
--  • Lets members update their own row (lock, leave, etc.)
-- ═══════════════════════════════════════════════════════════════════════════

DROP POLICY IF EXISTS "room_members: member can join"       ON public.room_members;
DROP POLICY IF EXISTS "room_members: member can update own" ON public.room_members;

-- ── INSERT: join as contestant (collecting only) ──────────────────────────
CREATE POLICY "room_members: contestant can join" ON public.room_members
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND role = 'contestant'
    AND EXISTS (
      SELECT 1 FROM public.rooms
      WHERE id = room_id AND status = 'collecting'
    )
  );

-- ── INSERT: join as audience (collecting or live, within capacity) ────────
CREATE POLICY "room_members: audience can join" ON public.room_members
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND role = 'audience'
    AND EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = room_id
        AND r.status IN ('collecting', 'live')
        AND r.max_audience > 0           -- host must have allowed audience
        AND (
          SELECT COUNT(*) FROM public.room_members rm
          WHERE rm.room_id = r.id
            AND rm.role = 'audience'
            AND rm.status = 'joined'
        ) < r.max_audience              -- capacity not full
    )
  );

-- ── UPDATE: members can update their own row (lock, leave, etc.) ──────────
CREATE POLICY "room_members: member can update own" ON public.room_members
  FOR UPDATE USING (auth.uid() = user_id);

-- ── Verify ────────────────────────────────────────────────────────────────
SELECT policyname, cmd FROM pg_policies
WHERE tablename = 'room_members'
ORDER BY cmd, policyname;
