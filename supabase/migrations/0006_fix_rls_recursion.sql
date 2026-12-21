-- ═══════════════════════════════════════════════════════════════════
-- Migration 0006: Fix infinite RLS recursion on profiles (42P17)
-- ═══════════════════════════════════════════════════════════════════
--
-- ROOT CAUSE:
--   Migration 0004 added this policy:
--     CREATE POLICY "profiles: admin can read all" ON profiles
--       FOR SELECT USING (
--         id = auth.uid()
--         OR EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true)
--       );
--   The EXISTS subquery reads FROM profiles while already INSIDE a profiles
--   policy → PostgreSQL detects the cycle and throws error 42P17.
--
-- FIX:
--   1. Drop the recursive policy.
--   2. Drop the conflicting "profiles: own row" FOR ALL policy (which also
--      covers SELECT, conflicting with the new one).
--   3. Create a SECURITY DEFINER helper function that reads profiles without
--      going through RLS (breaks the cycle).
--   4. Re-create clean, non-recursive policies.
--
-- RUN IN: Supabase Dashboard → SQL Editor
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. Drop the two conflicting / recursive policies ───────────────
DROP POLICY IF EXISTS "profiles: admin can read all" ON public.profiles;
DROP POLICY IF EXISTS "profiles: own row"            ON public.profiles;

-- ─── 2. SECURITY DEFINER helper: check admin without RLS ────────────
-- Runs as postgres (bypasses RLS) → no recursion.
CREATE OR REPLACE FUNCTION public.current_user_is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT is_admin FROM public.profiles WHERE id = auth.uid() LIMIT 1),
    false
  );
$$;

-- ─── 3. Clean non-recursive policies ────────────────────────────────

-- Every user can read and update their OWN row
CREATE POLICY "profiles: own row select" ON public.profiles
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "profiles: own row update" ON public.profiles
  FOR UPDATE USING (id = auth.uid());

-- Auto-create trigger inserts a row on signup (needs INSERT policy)
CREATE POLICY "profiles: own row insert" ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

-- Admins can read ALL profiles (uses DEFINER function — no recursion)
CREATE POLICY "profiles: admin can read all" ON public.profiles
  FOR SELECT USING (public.current_user_is_admin());

-- ─── 4. Back-fill missing profiles (same as 0005, idempotent) ───────
INSERT INTO public.profiles (id, display_name, locale)
SELECT
  u.id,
  COALESCE(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(u.email, '@', 1),
    'User'
  ),
  COALESCE(u.raw_user_meta_data->>'locale', 'en')
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;
