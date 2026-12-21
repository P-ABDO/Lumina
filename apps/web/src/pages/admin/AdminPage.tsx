import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { Card } from '../../components/ui/Card';
import { Spinner } from '../../components/ui/Spinner';
import { PageLayout } from '../../components/layout/PageLayout';

type SiteStats = {
  total_users: number;
  total_rooms: number;
  active_rooms: number;
  finished_rooms: number;
  total_photos: number;
  total_votes: number;
  rooms_last_7_days: number;
  users_last_7_days: number;
};

type UserRow = {
  id: string;
  display_name: string;
  created_at: string;
  is_admin: boolean;
};

function StatBlock({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div
      className="rounded-card p-5"
      style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-line)' }}
    >
      <div className="mb-1 text-sm font-medium" style={{ color: 'var(--color-muted)' }}>{label}</div>
      <div className="text-3xl font-bold" style={{ color: 'var(--color-ink)' }}>{value}</div>
      {sub && <div className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>{sub}</div>}
    </div>
  );
}

export default function AdminPage() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [isAdmin, setIsAdmin] = useState(false);
  const [siteStats, setSiteStats] = useState<SiteStats | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authLoading && !user) { navigate('/auth'); return; }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      const { data: profile } = await supabase
        .from('profiles')
        .select('is_admin')
        .eq('id', user.id)
        .single();

      if (!profile?.is_admin) {
        setError(t('admin.not_admin'));
        setLoading(false);
        return;
      }

      setIsAdmin(true);

      const { data: stats, error: statsErr } = await supabase.rpc('get_site_stats');
      if (statsErr) setError(statsErr.message);
      else setSiteStats(stats as SiteStats);

      const { data: userList } = await supabase
        .from('profiles')
        .select('id, display_name, created_at, is_admin')
        .order('created_at', { ascending: false })
        .limit(50);

      if (userList) setUsers(userList as UserRow[]);
      setLoading(false);
    })();
  }, [user, t]);

  const toggleAdmin = async (userId: string, currentlyAdmin: boolean) => {
    await supabase.from('profiles').update({ is_admin: !currentlyAdmin }).eq('id', userId);
    setUsers((prev) => prev.map((u) => u.id === userId ? { ...u, is_admin: !currentlyAdmin } : u));
  };

  if (authLoading || (user && loading)) {
    return (
      <PageLayout>
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8" style={{ color: 'var(--color-accent)' } as React.CSSProperties} />
        </div>
      </PageLayout>
    );
  }

  if (!user) return null;

  if (!isAdmin) {
    return (
      <PageLayout>
        <div className="py-20 text-center">
          <h1 className="text-xl font-bold" style={{ color: 'var(--color-ink)' }}>
            {t('admin.access_denied')}
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-muted)' }}>{error}</p>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <div className="mx-auto max-w-4xl">
        <div className="mb-8">
          <h1 className="text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
            {t('admin.title')}
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-muted)' }}>
            {t('admin.subtitle')}
          </p>
        </div>

        {siteStats && (
          <>
            <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
              {t('admin.site_stats')}
            </h2>
            <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatBlock label={t('admin.total_users')}    value={siteStats.total_users}
                sub={`+${siteStats.users_last_7_days} ${t('admin.this_week')}`} />
              <StatBlock label={t('admin.total_rooms')}    value={siteStats.total_rooms}
                sub={`+${siteStats.rooms_last_7_days} ${t('admin.this_week')}`} />
              <StatBlock label={t('admin.active_rooms')}   value={siteStats.active_rooms} />
              <StatBlock label={t('admin.finished_rooms')} value={siteStats.finished_rooms} />
              <StatBlock label={t('admin.total_photos')}   value={siteStats.total_photos} />
              <StatBlock label={t('admin.total_votes')}    value={siteStats.total_votes} />
            </div>
          </>
        )}

        <Card>
          <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
            {t('admin.recent_users')} ({users.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-line)' }}>
                  <th className="pb-2 text-start font-medium" style={{ color: 'var(--color-muted)' }}>
                    {t('admin.user_name')}
                  </th>
                  <th className="pb-2 text-start font-medium" style={{ color: 'var(--color-muted)' }}>
                    {t('admin.joined_at')}
                  </th>
                  <th className="pb-2 text-end font-medium" style={{ color: 'var(--color-muted)' }}>
                    {t('admin.role')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid var(--color-line)' }}>
                    <td className="py-2.5 font-medium" style={{ color: 'var(--color-ink)' }}>
                      {u.display_name || '—'}
                      {u.id === user?.id && (
                        <span className="ms-2 text-xs" style={{ color: 'var(--color-muted)' }}>(you)</span>
                      )}
                    </td>
                    <td className="py-2.5" style={{ color: 'var(--color-muted)' }}>
                      {new Date(u.created_at).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 text-end">
                      <button
                        onClick={() => { void toggleAdmin(u.id, u.is_admin); }}
                        className="rounded-full px-2 py-0.5 text-xs font-medium transition-opacity hover:opacity-70"
                        style={{
                          backgroundColor: u.is_admin ? 'rgba(217,149,43,0.15)' : 'var(--color-line)',
                          color: u.is_admin ? 'var(--color-accent)' : 'var(--color-muted)',
                        }}
                        disabled={u.id === user?.id}
                      >
                        {u.is_admin ? 'Admin' : 'User'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </PageLayout>
  );
}
