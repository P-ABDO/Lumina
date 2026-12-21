import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { PageLayout } from '../../components/layout/PageLayout';

type RoomRow = {
  id: string;
  title: string;
  code: string;
  status: string;
  created_at: string;
  host_id: string;
  photos_per_member: number;
};

const statusVariant: Record<string, 'default' | 'accent' | 'success' | 'danger'> = {
  collecting: 'accent',
  ready: 'accent',
  live: 'success',
  finished: 'default',
  paused: 'default',
  cancelled: 'danger',
};

export default function RoomsPage() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [joinCode, setJoinCode] = useState('');

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user) return;
    void supabase
      .from('room_members')
      .select('room_id, rooms!inner(id, title, code, status, created_at, host_id, photos_per_member)')
      .eq('user_id', user.id)
      .eq('status', 'joined')
      .then(({ data }) => {
        const rows = ((data ?? []) as unknown as Array<{ rooms: RoomRow }>).map((d) => d.rooms);
        setRooms(rows);
        setLoading(false);
      });
  }, [user]);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    // Navigate directly — JoinPage handles lookup and error display.
    // Any pre-validation here is blocked by RLS anyway.
    navigate(`/join/${code}`);
  };

  if (authLoading || loading) {
    return (
      <PageLayout>
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8 text-accent" />
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
            {t('nav.my_rooms')}
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-muted)' }}>
            {t('rooms.subtitle')}
          </p>
        </div>
        <Link to="/room/create">
          <Button>{t('home.cta_create')}</Button>
        </Link>
      </div>

      {/* Join by code */}
      <Card className="mb-6">
        <form onSubmit={handleJoin} className="flex gap-3">
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder={t('rooms.enter_code')}
            maxLength={8}
            className="flex-1 rounded-btn border px-3 py-2 font-mono text-sm uppercase outline-none focus:ring-2"
            style={{
              borderColor: 'var(--color-line)',
              backgroundColor: 'var(--color-canvas)',
              color: 'var(--color-ink)',
            }}
          />
          <Button type="submit" variant="secondary">
            {t('home.cta_join')}
          </Button>
        </form>
      </Card>

      {/* Room list */}
      {rooms.length === 0 ? (
        <div className="py-16 text-center">
          <div className="mb-4">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="mx-auto h-12 w-12" style={{ color: 'var(--color-muted)' }}>
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
              <circle cx="12" cy="13" r="4"/>
            </svg>
          </div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--color-ink)' }}>
            {t('rooms.none_yet')}
          </h2>
          <p className="mb-6 mt-2 text-sm" style={{ color: 'var(--color-muted)' }}>
            {t('rooms.none_yet_body')}
          </p>
          <Link to="/room/create">
            <Button>{t('home.cta_create')}</Button>
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => (
            <Link key={room.id} to={`/room/${room.id}`} className="block">
              <Card className="cursor-pointer transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 overflow-hidden">
                    <h3 className="truncate font-semibold" style={{ color: 'var(--color-ink)' }}>
                      {room.title}
                    </h3>
                    <p className="mt-0.5 font-mono text-xs" style={{ color: 'var(--color-muted)' }}>
                      {room.code}
                    </p>
                  </div>
                  <Badge variant={statusVariant[room.status] ?? 'default'}>
                    {t(`room.status.${room.status}`)}
                  </Badge>
                </div>
                <div className="mt-3 flex gap-4 text-xs" style={{ color: 'var(--color-muted)' }}>
                  <span>{room.photos_per_member} {t('rooms.photos_each')}</span>
                  <span>
                    {room.host_id === user?.id
                      ? t('rooms.host')
                      : t('rooms.contestant')}
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </PageLayout>
  );
}
