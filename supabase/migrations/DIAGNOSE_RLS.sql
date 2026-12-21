-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — ROOT CAUSE TEST FOR RLS VIOLATIONS
-- Run each section separately in Supabase SQL Editor to diagnose
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── TEST 1: Can you see your own profile as the logged-in user? ─────────────
-- Replace <your-user-id> with your UUID from Supabase Auth → Users
-- (e.g. '8d1f556b-0cf1-4f8a-b713-5fa1f9a14220')
-- Run this in the Supabase SQL Editor (runs as postgres, bypasses RLS):

SELECT id, display_name FROM public.profiles WHERE id = '8d1f556b-0cf1-4f8a-b713-5fa1f9a14220';
-- If 0 rows: profile doesn't exist → back-fill SQL will fix it
-- If 1 row: profile exists, the RLS policy on SELECT must be broken

-- ─── TEST 2: Check what EXACTLY the rooms INSERT policy does ─────────────────
-- This should return "true" when you are logged in
-- (The SQL editor runs as postgres so it bypasses auth — just confirms the policy text)

SELECT policyname, cmd, with_check
FROM pg_policies
WHERE tablename = 'rooms' AND cmd = 'INSERT';

-- ─── TEST 3: Check if the 'limits' column has a NOT NULL constraint ──────────
-- The rooms table has: limits jsonb NOT NULL DEFAULT '{}'
-- If the INSERT is missing this column, Postgres might reject it differently

SELECT column_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'rooms' AND table_schema = 'public'
ORDER BY ordinal_position;

-- ─── EMERGENCY: Temporarily disable RLS on rooms for testing ─────────────────
-- ONLY run this temporarily to confirm the data inserts correctly without RLS.
-- Re-enable immediately after testing!
--
-- ALTER TABLE public.rooms DISABLE ROW LEVEL SECURITY;
-- (test your room creation in the app)
-- ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

-- ─── PERMANENT FIX: If the issue is an expired session, the app will ──────────
-- redirect you to /auth. After fresh login, try creating a room again.
-- ═══════════════════════════════════════════════════════════════════════════
