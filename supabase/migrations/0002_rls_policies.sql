-- ═══════════════════════════════════════════════════════════════════
-- Lumina · رُؤى — Row Level Security Policies
-- Migration: 0002_rls_policies
-- ═══════════════════════════════════════════════════════════════════
-- Philosophy: DENY by default; every table needs an explicit policy.
-- Write operations go through RPC functions only.
-- ═══════════════════════════════════════════════════════════════════

ALTER TABLE profiles         ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms            ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_members     ENABLE ROW LEVEL SECURITY;
ALTER TABLE invites          ENABLE ROW LEVEL SECURITY;
ALTER TABLE photos           ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_owners     ENABLE ROW LEVEL SECURITY;
ALTER TABLE rounds           ENABLE ROW LEVEL SECURITY;
ALTER TABLE round_items      ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_state       ENABLE ROW LEVEL SECURITY;
ALTER TABLE votes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE round_results    ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_results    ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log        ENABLE ROW LEVEL SECURITY;

-- ─── Helper function ───────────────────────────────────────────────
-- Returns true if the calling user is a joined member of the room.
-- SECURITY DEFINER on purpose: the function reads room_members, whose own
-- policy calls this function — with SECURITY INVOKER that is an infinite
-- RLS recursion. DEFINER bypasses RLS inside the function and breaks the loop.
-- search_path = '' + schema-qualified names is the safe-DEFINER pattern.
CREATE OR REPLACE FUNCTION is_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.room_members
    WHERE room_id = p_room_id
      AND user_id = auth.uid()
      AND status = 'joined'
  );
$$;

-- ─── profiles ──────────────────────────────────────────────────────
CREATE POLICY "profiles: own row" ON profiles
  FOR ALL USING (id = auth.uid());

-- ─── rooms ─────────────────────────────────────────────────────────
CREATE POLICY "rooms: members can read" ON rooms
  FOR SELECT USING (is_room_member(id));

-- ─── room_members ──────────────────────────────────────────────────
CREATE POLICY "room_members: members can read their room's list" ON room_members
  FOR SELECT USING (is_room_member(room_id));

-- ─── invites ───────────────────────────────────────────────────────
-- Only the host can read invites (token hashes)
CREATE POLICY "invites: host only" ON invites
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM rooms WHERE id = room_id AND host_id = auth.uid()
    )
  );

-- ─── photos ────────────────────────────────────────────────────────
CREATE POLICY "photos: members can read" ON photos
  FOR SELECT USING (is_room_member(room_id));

-- ─── photo_owners: NEVER readable during contest ───────────────────
-- Only the owner can see their own row; and only after the room is finished.
CREATE POLICY "photo_owners: owner after finish" ON photo_owners
  FOR SELECT USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM photos p
      JOIN rooms r ON r.id = p.room_id
      WHERE p.id = photo_id
        AND r.status = 'finished'
        AND is_room_member(r.id)
    )
  );

-- ─── rounds ────────────────────────────────────────────────────────
CREATE POLICY "rounds: members can read" ON rounds
  FOR SELECT USING (is_room_member(room_id));

-- ─── round_items ───────────────────────────────────────────────────
CREATE POLICY "round_items: members can read" ON round_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM rounds WHERE id = round_id AND is_room_member(room_id)
    )
  );

-- ─── room_state ────────────────────────────────────────────────────
CREATE POLICY "room_state: members can read" ON room_state
  FOR SELECT USING (is_room_member(room_id));

-- ─── votes: voter sees only their own rows ─────────────────────────
CREATE POLICY "votes: voter sees own votes" ON votes
  FOR SELECT USING (voter_id = auth.uid());

-- ─── round_results ─────────────────────────────────────────────────
CREATE POLICY "round_results: members can read" ON round_results
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM rounds WHERE id = round_id AND is_room_member(room_id)
    )
  );

-- ─── photo_results ─────────────────────────────────────────────────
CREATE POLICY "photo_results: members can read" ON photo_results
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM rounds WHERE id = round_id AND is_room_member(room_id)
    )
  );

-- ─── audit_log: host only ──────────────────────────────────────────
CREATE POLICY "audit_log: host can read" ON audit_log
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM rooms WHERE id = room_id AND host_id = auth.uid()
    )
  );
