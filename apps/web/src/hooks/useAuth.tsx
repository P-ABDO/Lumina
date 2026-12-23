/**
 * AuthContext — single global auth state shared across the entire app.
 *
 * KEY FIX: On startup we call refreshSession() if the stored token expires
 * in < 300s. This ensures auth.uid() is always valid for write operations.
 *
 * SIGN-OUT: markIntentionalSignOut() flags deliberate sign-outs so the
 * "session expired" banner is NOT shown to the user.
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

// ── Module-level intentional sign-out flag ──────────────────────────────────
let _intentionalSignOut = false;

/** Call this BEFORE supabase.auth.signOut() to suppress the expired banner. */
export function markIntentionalSignOut() {
  _intentionalSignOut = true;
}

// ── Context type ─────────────────────────────────────────────────────────────
export type AuthState = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  sessionExpired: boolean;
};

const AuthContext = createContext<AuthState>({
  user: null,
  session: null,
  loading: true,
  sessionExpired: false,
});

// ── Provider ──────────────────────────────────────────────────────────────────
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    session: null,
    loading: true,
    sessionExpired: false,
  });

  const setFromSession = useCallback((session: Session | null, expired = false) => {
    setState((prev) => {
      const nextUser = session?.user ?? null;
      // Preserve existing user reference if the same user is still signed in
      const sameUser =
        prev.user &&
        nextUser &&
        prev.user.id === nextUser.id &&
        prev.user.updated_at === nextUser.updated_at;

      return {
        user: sameUser ? prev.user : nextUser,
        session,
        loading: false,
        sessionExpired: expired,
      };
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      // 1. Get the locally-stored session
      const { data: { session: stored } } = await supabase.auth.getSession();

      if (cancelled) return;

      if (!stored) {
        // No session at all
        setFromSession(null);
        return;
      }

      // 2. If the token is expired OR expires in < 5 min, refresh it proactively.
      // This guarantees auth.uid() is valid for any immediately-following write.
      const expiresAt = stored.expires_at ?? 0;
      const nowSecs = Math.floor(Date.now() / 1000);
      const secondsLeft = expiresAt - nowSecs;

      if (secondsLeft < 300) {
        const { data: { session: refreshed }, error } = await supabase.auth.refreshSession();
        if (cancelled) return;
        if (error || !refreshed) {
          // Refresh failed — treat as unauthenticated
          setFromSession(null);
          return;
        }
        setFromSession(refreshed);
      } else {
        setFromSession(stored);
      }
    })();

    // 3. Keep in sync with future auth events
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;

      if (event === 'SIGNED_OUT') {
        const wasIntentional = _intentionalSignOut;
        _intentionalSignOut = false;
        setState({
          user: null,
          session: null,
          loading: false,
          sessionExpired: !wasIntentional,
        });
        return;
      }

      setFromSession(session);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [setFromSession]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

/** Use anywhere in the app — returns the same shared state object */
export function useAuth(): AuthState {
  return useContext(AuthContext);
}
