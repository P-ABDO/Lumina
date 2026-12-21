import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { manageRoomMember } from '../../lib/roomActions';
import { Button } from '../ui/Button';

type Props = {
  roomId: string;
  targetUserId: string;
  role: string;
  onDone: () => Promise<void> | void;
  onError?: (msg: string) => void;
};

/**
 * Host-only buttons to move a contestant to audience or remove any participant
 * from the contest (automatically removes their photos).
 */
export function MemberActionButtons({ roomId, targetUserId, role, onDone, onError }: Props) {
  const { t } = useTranslation();
  const [busyAction, setBusyAction] = useState<'remove' | 'to_audience' | null>(null);

  const runAction = async (action: 'remove' | 'to_audience') => {
    setBusyAction(action);
    try {
      await manageRoomMember(roomId, targetUserId, action);
      await onDone();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('common.error');
      onError?.(msg);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {role !== 'audience' && (
        <Button
          variant="ghost"
          size="sm"
          loading={busyAction === 'to_audience'}
          disabled={busyAction !== null}
          onClick={() => { void runAction('to_audience'); }}
        >
          {t('room.make_audience')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        loading={busyAction === 'remove'}
        disabled={busyAction !== null}
        onClick={() => { void runAction('remove'); }}
        style={{ color: 'var(--color-danger)' }}
      >
        {t('room.remove_member')}
      </Button>
    </div>
  );
}
