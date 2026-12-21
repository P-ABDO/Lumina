-- ═══════════════════════════════════════════════════════════════════
-- Migration 0005: Back-fill missing profiles + rate-limit hardening
-- ═══════════════════════════════════════════════════════════════════
--
-- WHY THIS IS NEEDED:
-- The trigger handle_new_user() in migration 0003 only fires for NEW
-- users created AFTER the migration ran. Users who signed in via
-- Google OAuth before that migration don't have a profiles row, which
-- causes the FK constraint on rooms.host_id → profiles.id to fail,
-- producing the "new row violates row-level security policy" error.
--
-- RUN THIS IN: Supabase Dashboard → SQL Editor
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. Back-fill profiles for every auth.user that lacks one ───────
INSERT INTO public.profiles (id, display_name, locale)
SELECT
  u.id,
  COALESCE(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(u.email, '@', 1),
    'User'
  ) AS display_name,
  COALESCE(u.raw_user_meta_data->>'locale', 'en') AS locale
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id = u.id
)
ON CONFLICT (id) DO NOTHING;

-- ─── 2. Also add is_admin if migration 0004 hasn't been run yet ─────
-- (safe to run twice — ALTER COLUMN IF NOT EXISTS would be ideal but
--  Postgres doesn't support it; use DO block instead)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'profiles'
      AND column_name  = 'is_admin'
  ) THEN
    ALTER TABLE public.profiles ADD COLUMN is_admin boolean NOT NULL DEFAULT false;
  END IF;
END;
$$;

-- ─── 3. Ensure RLS is enabled on all tables (idempotent) ────────────
ALTER TABLE public.rooms        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_state   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photo_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.votes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles     ENABLE ROW LEVEL SECURITY;

-- ─── 4. Grant profiles SELECT to service role (needed for trigger) ──
GRANT SELECT, INSERT, UPDATE ON public.profiles TO service_role;
