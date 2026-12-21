-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — FINAL JOIN FIX
-- Run this in Supabase SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- Drop the old version that required auth.uid() (returned empty for unready sessions)
DROP FUNCTION IF EXISTS public.get_room_by_code(text);

-- New version: returns room info to ANY authenticated user who has the exact code.
-- The 6-char code is itself the access secret.
-- We keep it restricted to 'authenticated' role (not anon) so bots can't enumerate.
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

-- Allow authenticated users to call it (not anon)
REVOKE ALL ON FUNCTION public.get_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_room_by_code(text) TO authenticated;

-- Verify
SELECT routine_name FROM information_schema.routines
WHERE routine_schema = 'public' AND routine_name = 'get_room_by_code';
