// Edge Function: cast_vote
// Validates and records a vote. All business rules enforced server-side.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface VoteRequest {
  room_id: string;
  round_id: string;
  photo_id: string;
  score: number;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return new Response('Unauthorized', { status: 401 });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { global: { headers: { Authorization: authHeader } } }
  );

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return new Response('Unauthorized', { status: 401 });

  const body = await req.json() as VoteRequest;
  const { room_id, round_id, photo_id, score } = body;

  // 1. Validate score range
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    return new Response(JSON.stringify({ error: 'score must be integer 1–10' }), { status: 422 });
  }

  // 2. Verify user is a joined member of the room
  const { data: member } = await supabase
    .from('room_members')
    .select('role, status')
    .eq('room_id', room_id)
    .eq('user_id', user.id)
    .single();

  if (!member || member.status !== 'joined') {
    return new Response(JSON.stringify({ error: 'not a member' }), { status: 403 });
  }

  // 3. Verify room is live
  const { data: room } = await supabase
    .from('rooms')
    .select('status')
    .eq('id', room_id)
    .single();

  if (!room || room.status !== 'live') {
    return new Response(JSON.stringify({ error: 'room is not live' }), { status: 409 });
  }

  // 4. Verify round phase is 'voting' or 'catch_up'
  const { data: round } = await supabase
    .from('rounds')
    .select('phase')
    .eq('id', round_id)
    .single();

  if (!round || !['voting', 'catch_up'].includes(round.phase)) {
    return new Response(JSON.stringify({ error: 'not in voting phase' }), { status: 409 });
  }

  // 5. Verify photo is in this round and is the current item
  const { data: state } = await supabase
    .from('room_state')
    .select('item_pos')
    .eq('room_id', room_id)
    .single();

  const { data: item } = await supabase
    .from('round_items')
    .select('photo_id')
    .eq('round_id', round_id)
    .eq('position', state?.item_pos ?? -1)
    .single();

  if (!item || item.photo_id !== photo_id) {
    return new Response(JSON.stringify({ error: 'photo is not the current item' }), { status: 409 });
  }

  // 6. CRITICAL: Verify voter is NOT the photo owner
  const { data: ownership } = await supabase
    .from('photo_owners')
    .select('owner_id')
    .eq('photo_id', photo_id)
    .single();

  if (ownership?.owner_id === user.id) {
    return new Response(JSON.stringify({ error: 'cannot vote for own photo' }), { status: 403 });
  }

  // 7. Upsert vote (allows updating score before photo closes)
  const { error: voteError } = await supabase
    .from('votes')
    .upsert(
      { round_id, photo_id, voter_id: user.id, score },
      { onConflict: 'round_id,photo_id,voter_id' }
    );

  if (voteError) {
    return new Response(JSON.stringify({ error: voteError.message }), { status: 500 });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
