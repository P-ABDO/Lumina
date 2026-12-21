import { supabase } from './supabase';

export type RoomMemberRow = {
  user_id: string;
  role: string;
  status: string;
  locked: boolean;
  out_round: number | null;
  profiles: { display_name: string } | null;
};

export type TallyResultRow = {
  contestant_id: string;
  rank: number;
  round_average: number;
  qualifies: boolean;
};

/**
 * Host-only action: remove a member from the contest or convert a contestant
 * into an audience member at any stage, deleting their photos from DB & storage.
 */
export async function manageRoomMember(
  roomId: string,
  targetUserId: string,
  action: 'remove' | 'to_audience',
): Promise<void> {
  await supabase.auth.refreshSession().catch(() => null);

  const { data, error } = await supabase.rpc('host_manage_member', {
    p_room_id: roomId,
    p_target_user_id: targetUserId,
    p_action: action,
  });

  if (error) {
    throw new Error(error.message);
  }

  const paths = (data as { deleted_paths?: string[] } | null)?.deleted_paths ?? [];
  if (paths.length > 0) {
    await supabase.storage.from('photos').remove(paths);
  }
}

/**
 * Host-only action: tally all votes server-side for a round and return the
 * authoritative ranked contestants (single source of truth across all clients).
 */
export async function tallyRoundResults(roundId: string): Promise<TallyResultRow[]> {
  await supabase.auth.refreshSession().catch(() => null);

  const { data, error } = await supabase.rpc('tally_round_results', {
    p_round_id: roundId,
  });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as Array<{
    contestant_id: string;
    rank: number;
    round_average: number | string;
    qualifies: boolean;
  }>).map((r) => ({
    contestant_id: r.contestant_id,
    rank: r.rank,
    round_average: Number(r.round_average),
    qualifies: r.qualifies,
  }));
}
