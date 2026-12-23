import { lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from './hooks/useAuth';
import { SessionExpiredBanner } from './components/ui/SessionExpiredBanner';

const HomePage         = lazy(() => import('./pages/HomePage'));
const AuthPage         = lazy(() => import('./pages/auth/AuthPage'));
const AuthCallbackPage = lazy(() => import('./pages/auth/AuthCallbackPage'));
const RoomsPage        = lazy(() => import('./pages/room/RoomsPage'));
const CreateRoomPage   = lazy(() => import('./pages/room/CreateRoomPage'));
const RoomPage         = lazy(() => import('./pages/room/RoomPage'));
const VotePage         = lazy(() => import('./pages/room/VotePage'));
const ResultsPage      = lazy(() => import('./pages/room/ResultsPage'));
const JoinPage         = lazy(() => import('./pages/room/JoinPage'));
const ProfilePage      = lazy(() => import('./pages/ProfilePage'));
const AdminPage        = lazy(() => import('./pages/admin/AdminPage'));
const PrivacyPage      = lazy(() => import('./pages/legal/PrivacyPage'));
const TermsPage        = lazy(() => import('./pages/legal/TermsPage'));
const NotFoundPage     = lazy(() => import('./pages/NotFoundPage'));

function LoadingScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center" style={{ backgroundColor: 'var(--color-canvas)' }}>
      <svg className="h-8 w-8 animate-spin" viewBox="0 0 24 24" fill="none" style={{ color: 'var(--color-accent)' }}>
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
    </div>
  );
}

export default function App() {
  const { i18n } = useTranslation();
  const { sessionExpired } = useAuth();
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Sync dir and lang attribute
  useEffect(() => {
    const isAr = i18n.language.startsWith('ar');
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  // Reset banner each time session expires
  useEffect(() => {
    if (sessionExpired) setBannerDismissed(false);
  }, [sessionExpired]);

  return (
    <>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/"                 element={<HomePage />} />
          <Route path="/auth"             element={<AuthPage />} />
          <Route path="/auth/callback"    element={<AuthCallbackPage />} />
          <Route path="/rooms"            element={<RoomsPage />} />
          <Route path="/room/create"      element={<CreateRoomPage />} />
          <Route path="/room/:id"         element={<RoomPage />} />
          <Route path="/room/:id/vote"    element={<VotePage />} />
          <Route path="/room/:id/results" element={<ResultsPage />} />
          <Route path="/join/:code"       element={<JoinPage />} />
          <Route path="/profile"          element={<ProfilePage />} />
          <Route path="/admin"            element={<AdminPage />} />
          <Route path="/privacy"          element={<PrivacyPage />} />
          <Route path="/terms"            element={<TermsPage />} />
          <Route path="*"                 element={<NotFoundPage />} />
        </Routes>
      </Suspense>

      {sessionExpired && !bannerDismissed && (
        <SessionExpiredBanner onDismiss={() => setBannerDismissed(true)} />
      )}
    </>
  );
}
