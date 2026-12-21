import { useTranslation } from 'react-i18next';
import type { RoomMemberRow } from '../../lib/roomActions';
import { Badge } from '../ui/Badge';
import { MemberActionButtons } from './MemberActionButtons';

type Props = {
  roomId: string;
  hostId: string;
  members: Array<Pick<RoomMemberRow, 'user_id' | 'role' | 'profiles'>>;
  error: string;
  onError: (msg: string) => void;
  onDone: () => Promise<void> | void;
};

/**
 * Shared participant management list rendered for hosts during live voting and results.
 */
export function HostParticipantsSection({ roomId, hostId, members, error, onError, onDone }: Props) {
  const { t } = useTranslation();
  const others = members.filter((m) => m.user_id !== hostId);
  if (others.length === 0) return null;

  return (
    <div>
      {error && (
        <div
          className="mb-3 rounded-btn border p-2.5 text-xs"
          style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
        >
          {error}
        </div>
      )}
      <div className="flex flex-col gap-2">
        {others.map((m) => (
          <div
            key={m.user_id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-btn px-3 py-2"
            style={{ backgroundColor: 'var(--color-canvas)' }}
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
                {m.profiles?.display_name ?? t('room.unknown')}
              </span>
              {m.role === 'audience' && <Badge>{t('room.audience')}</Badge>}
            </div>
            <MemberActionButtons
              roomId={roomId}
              targetUserId={m.user_id}
              role={m.role}
              onDone={onDone}
              onError={onError}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
