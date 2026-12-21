import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    // Use the default storage key so sessions from previous versions are found.
    // Custom keys can cause "phantom sessions" where the UI shows a user but
    // the Supabase client uses a different (empty) storage key → auth.uid() = null.
    // storageKey: 'lumina-auth',  ← REMOVED (was causing RLS failures)
  },
});

/**
 * Call this before any write operation to guarantee the JWT is fresh.
 * Returns true if a valid session exists, false if the user must re-login.
 *
 * Strategy:
 *  1. getSession() → checks localStorage (may be expired)
 *  2. If token is expired OR expires in < 120s → refreshSession()
 *  3. If refresh fails → return false (caller redirects to /auth)
 */
export async function ensureFreshSession(): Promise<boolean> {
  const { data: { session }, error: sessErr } = await supabase.auth.getSession();

  if (sessErr || !session) return false;

  const expiresAt = session.expires_at ?? 0;
  const nowSecs = Math.floor(Date.now() / 1000);

  // If still fresh, nothing to do
  if (expiresAt - nowSecs >= 120) return true;

  // Token is expired or expiring soon — force a refresh
  const { data: { session: refreshed }, error: refreshErr } =
    await supabase.auth.refreshSession();

  return !refreshErr && !!refreshed;
}
