-- ═══════════════════════════════════════════════════════════════════
-- Migration 0003: Write policies + profiles auto-create
-- ═══════════════════════════════════════════════════════════════════

-- ─── Allow authenticated users to INSERT into rooms ────────────────
CREATE POLICY "rooms: host can insert" ON rooms
  FOR INSERT WITH CHECK (auth.uid() = host_id);

CREATE POLICY "rooms: host can update" ON rooms
  FOR UPDATE USING (auth.uid() = host_id);

-- ─── room_members: insert (joining) ────────────────────────────────
CREATE POLICY "room_members: self can insert" ON room_members
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "room_members: self can update own row" ON room_members
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "room_members: host can update members" ON room_members
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── room_state: host can insert + anyone in room can read ─────────
CREATE POLICY "room_state: host can insert" ON room_state
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM rooms WHERE id = room_id AND host_id = auth.uid())
  );

CREATE POLICY "room_state: host can update" ON room_state
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM rooms WHERE id = room_id AND host_id = auth.uid())
  );

-- ─── photos: contestant can insert ─────────────────────────────────
CREATE POLICY "photos: contestant can insert" ON photos
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM room_members
      WHERE room_id = photos.room_id
        AND user_id = auth.uid()
        AND status = 'joined'
        AND role != 'audience'
    )
  );

CREATE POLICY "photos: owner can delete" ON photos
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM photo_owners WHERE photo_id = id AND owner_id = auth.uid())
  );

-- ─── photo_owners: contestant can insert ───────────────────────────
CREATE POLICY "photo_owners: contestant can insert" ON photo_owners
  FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "photo_owners: owner can delete" ON photo_owners
  FOR DELETE USING (auth.uid() = owner_id);

-- ─── votes: members can insert/update ──────────────────────────────
CREATE POLICY "votes: member can insert" ON votes
  FOR INSERT WITH CHECK (
    auth.uid() = voter_id
    AND EXISTS (
      SELECT 1 FROM rounds r
      JOIN room_members rm ON rm.room_id = r.room_id
      WHERE r.id = round_id AND rm.user_id = auth.uid() AND rm.status = 'joined'
    )
  );

CREATE POLICY "votes: voter can update own vote" ON votes
  FOR UPDATE USING (auth.uid() = voter_id);

-- ─── Auto-create profile on signup ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, locale)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      split_part(NEW.email, '@', 1)
    ),
    COALESCE(NEW.raw_user_meta_data->>'locale', 'en')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
