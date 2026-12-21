import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase, ensureFreshSession } from '../../lib/supabase';
import { copyToClipboard } from '../../lib/utils';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Card } from '../../components/ui/Card';
import { PageLayout } from '../../components/layout/PageLayout';

type Step = 1 | 2 | 3;

function generateCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function StepDot({ step, current }: { step: number; current: number }) {
  const done = current > step;
  const active = current === step;
  return (
    <div
      className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold transition-all"
      style={{
        backgroundColor: done || active ? 'var(--color-accent)' : 'var(--color-line)',
        color: done || active ? 'white' : 'var(--color-muted)',
      }}
    >
      {done ? '✓' : step}
    </div>
  );
}

export default function CreateRoomPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [step, setStep] = useState<Step>(1);
  const [title, setTitle] = useState('');
  const [photosPerMember, setPhotosPerMember] = useState(5);
  const [secondsPerPhoto, setSecondsPerPhoto] = useState(30);
  const [maxAudience, setMaxAudience] = useState(3);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [roomData, setRoomData] = useState<{ id: string; code: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!loading && !user) navigate('/auth?redirect=/room/create');
  }, [user, loading, navigate]);

  const stepLabels = [t('create.step1'), t('create.step2'), t('create.step3')];

  const handleStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setStep(2);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) { navigate('/auth'); return; }
    setCreating(true);
    setError('');

    try {
      // ── Always ensure a fresh JWT before writing ──────────────────────
      // refreshSession() fetches a live token from Supabase auth server,
      // guaranteeing auth.uid() is valid for the upcoming PostgREST calls.
      const { data: { session: freshSession }, error: refreshErr } =
        await supabase.auth.refreshSession();

      if (refreshErr || !freshSession) {
        // Refresh failed — session is gone, redirect to login
        navigate('/auth?redirect=/room/create', { replace: true });
        return;
      }

      const code = generateCode();

      const { data: roomRow, error: roomErr } = await supabase
        .from('rooms')
        .insert({
          host_id: user.id,
          title: title.trim(),
          code,
          photos_per_member: photosPerMember,
          seconds_per_photo: secondsPerPhoto,
          max_audience: maxAudience,
          status: 'collecting',
        })
        .select('id, code')
        .single();

      if (roomErr || !roomRow) throw new Error(roomErr?.message ?? 'Failed to create room');

      // Add host as contestant
      const { error: memberErr } = await supabase.from('room_members').insert({
        room_id: roomRow.id,
        user_id: user.id,
        role: 'contestant',
        status: 'joined',
        joined_at: new Date().toISOString(),
      });
      if (memberErr) throw new Error(memberErr.message);

      // Create room state
      const { error: stateErr } = await supabase.from('room_state').insert({
        room_id: roomRow.id,
        round_no: 0,
        item_pos: 0,
        paused: false,
      });
      if (stateErr) throw new Error(stateErr.message);

      setRoomData(roomRow);
      setStep(3);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setCreating(false);
    }
  };

  const copyInviteLink = () => {
    if (!roomData) return;
    void copyToClipboard(`${window.location.origin}/join/${roomData.code}`).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  if (loading) return null;

  return (
    <PageLayout>
      <div className="mx-auto max-w-lg">
        {/* Breadcrumb */}
        <div className="mb-6 flex items-center gap-2 text-sm" style={{ color: 'var(--color-muted)' }}>
          <button onClick={() => navigate('/rooms')} className="hover:underline">
            {t('nav.my_rooms')}
          </button>
          <span>/</span>
          <span style={{ color: 'var(--color-ink)' }}>{t('nav.create_room')}</span>
        </div>

        {/* Step indicator */}
        <div className="mb-8 flex items-center">
          {([1, 2, 3] as Step[]).map((s, i) => (
            <div key={s} className="flex flex-1 items-center">
              <div className="flex items-center gap-2">
                <StepDot step={s} current={step} />
                <span
                  className="hidden text-sm font-medium sm:block"
                  style={{ color: step === s ? 'var(--color-ink)' : 'var(--color-muted)' }}
                >
                  {stepLabels[i]}
                </span>
              </div>
              {s < 3 && (
                <div className="mx-3 h-px flex-1" style={{ backgroundColor: 'var(--color-line)' }} />
              )}
            </div>
          ))}
        </div>

        {/* ── Step 1: Name ──────────────────────────────────────────── */}
        {step === 1 && (
          <Card>
            <h2 className="mb-6 text-xl font-bold" style={{ color: 'var(--color-ink)' }}>
              {t('create.name_title')}
            </h2>
            <form onSubmit={handleStep1} className="flex flex-col gap-4">
              <Input
                label={t('create.room_name')}
                placeholder={t('create.room_name_placeholder')}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                autoFocus
                required
              />
              <Button type="submit" size="lg" className="w-full" disabled={!title.trim()}>
                {t('common.next')} →
              </Button>
            </form>
          </Card>
        )}

        {/* ── Step 2: Rules ─────────────────────────────────────────── */}
        {step === 2 && (
          <Card>
            <h2 className="mb-6 text-xl font-bold" style={{ color: 'var(--color-ink)' }}>
              {t('create.rules_title')}
            </h2>
            <form onSubmit={handleCreate} className="flex flex-col gap-6">
              {/* Photos per member */}
              <div>
                <label className="mb-2 block text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
                  {t('create.photos_per_member')}:{' '}
                  <strong style={{ color: 'var(--color-accent)' }}>{photosPerMember}</strong>
                </label>
                <input
                  type="range" min={3} max={10} step={1}
                  value={photosPerMember}
                  onChange={(e) => setPhotosPerMember(Number(e.target.value))}
                  className="w-full"
                />
                <div className="mt-1 flex justify-between text-xs" style={{ color: 'var(--color-muted)' }}>
                  <span>3</span><span>10</span>
                </div>
              </div>

              {/* Seconds per photo */}
              <div>
                <label className="mb-2 block text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
                  {t('create.seconds_per_photo')}:{' '}
                  <strong style={{ color: 'var(--color-accent)' }}>{secondsPerPhoto}s</strong>
                </label>
                <input
                  type="range" min={10} max={120} step={5}
                  value={secondsPerPhoto}
                  onChange={(e) => setSecondsPerPhoto(Number(e.target.value))}
                  className="w-full"
                />
                <div className="mt-1 flex justify-between text-xs" style={{ color: 'var(--color-muted)' }}>
                  <span>10s</span><span>120s</span>
                </div>
              </div>

              {/* Max audience — with description */}
              <div>
                <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
                  {t('create.max_audience')}:{' '}
                  <strong style={{ color: 'var(--color-accent)' }}>{maxAudience}</strong>
                </label>
                {/* Audience description */}
                <p className="mb-3 text-xs" style={{ color: 'var(--color-muted)' }}>
                  {t('create.audience_hint')}
                </p>
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMaxAudience(n)}
                      className="flex-1 rounded-btn border py-2 text-sm font-medium transition-all"
                      style={{
                        borderColor: maxAudience === n ? 'var(--color-accent)' : 'var(--color-line)',
                        backgroundColor: maxAudience === n ? 'var(--color-accent)' : 'transparent',
                        color: maxAudience === n ? 'white' : 'var(--color-ink)',
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Summary box */}
              <div
                className="rounded-btn p-3 text-xs space-y-1"
                style={{ backgroundColor: 'var(--color-canvas)', color: 'var(--color-muted)' }}
              >
                <p>{photosPerMember} {t('create.summary_photos')}</p>
                <p>{secondsPerPhoto}s {t('create.summary_time')}</p>
                <p>{t('create.summary_audience', { n: maxAudience })}</p>
              </div>

              {error && (
                <div className="rounded-btn border p-3 text-sm" style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}>
                  {error}
                </div>
              )}

              <div className="flex gap-3">
                <Button type="button" variant="ghost" onClick={() => setStep(1)} className="flex-1">
                  ← {t('common.back')}
                </Button>
                <Button type="submit" loading={creating} className="flex-1" size="lg">
                  {t('create.create_btn')}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {/* ── Step 3: Invite ────────────────────────────────────────── */}
        {step === 3 && roomData && (
          <Card>
            <div className="mb-6 text-center">
              <h2 className="text-xl font-bold" style={{ color: 'var(--color-ink)' }}>
                {t('create.ready_title')}
              </h2>
              <p className="mt-2 text-sm" style={{ color: 'var(--color-muted)' }}>
                {t('create.ready_body')}
              </p>
            </div>

            <div className="mb-4 rounded-card p-5 text-center" style={{ backgroundColor: 'var(--color-canvas)' }}>
              <p className="mb-1 text-xs font-medium uppercase tracking-widest" style={{ color: 'var(--color-muted)' }}>
                {t('create.room_code')}
              </p>
              <p className="font-mono text-4xl font-bold tracking-widest" style={{ color: 'var(--color-accent)' }}>
                {roomData.code}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <Button onClick={copyInviteLink} variant="secondary" className="w-full">
                {copied ? `✓ ${t('create.copied')}` : t('create.copy_link')}
              </Button>
              <Button onClick={() => navigate(`/room/${roomData.id}`)} className="w-full" size="lg">
                {t('create.go_to_room')} →
              </Button>
            </div>
          </Card>
        )}
      </div>
    </PageLayout>
  );
}
