// Edge Function: sign_upload
// Issues a signed upload URL after verifying membership and photo count limits.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface SignUploadRequest {
  room_id: string;
  photo_id: string; // client-generated UUID
  file_type: 'image/webp' | 'image/jpeg';
  file_size: number; // bytes
}

const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2MB per photo
const ALLOWED_TYPES = new Set(['image/webp', 'image/jpeg']);

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return new Response('Unauthorized', { status: 401 });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { global: { headers: { Authorization: authHeader } } }
  );

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return new Response('Unauthorized', { status: 401 });

  const body = await req.json() as SignUploadRequest;
  const { room_id, photo_id, file_type, file_size } = body;

  // Validate file type and size
  if (!ALLOWED_TYPES.has(file_type)) {
    return new Response(JSON.stringify({ error: 'invalid file type' }), { status: 422 });
  }
  if (file_size > MAX_FILE_SIZE) {
    return new Response(JSON.stringify({ error: 'file too large (max 2MB)' }), { status: 413 });
  }

  // Verify membership
  const { data: member } = await supabase
    .from('room_members')
    .select('role, status')
    .eq('room_id', room_id)
    .eq('user_id', user.id)
    .single();

  if (!member || member.status !== 'joined' || member.role === 'audience') {
    return new Response(JSON.stringify({ error: 'not a contestant' }), { status: 403 });
  }

  // Verify room is still in collecting phase
  const { data: room } = await supabase
    .from('rooms')
    .select('status, photos_per_member')
    .eq('id', room_id)
    .single();

  if (!room || room.status !== 'collecting') {
    return new Response(JSON.stringify({ error: 'room is not accepting photos' }), { status: 409 });
  }

  // Count existing photos by this user in this room
  const { count } = await supabase
    .from('photo_owners')
    .select('photo_id', { count: 'exact', head: true })
    .eq('owner_id', user.id)
    .in(
      'photo_id',
      (await supabase.from('photos').select('id').eq('room_id', room_id)).data?.map((p: { id: string }) => p.id) ?? []
    );

  if ((count ?? 0) >= room.photos_per_member) {
    return new Response(JSON.stringify({ error: 'photo limit reached' }), { status: 409 });
  }

  // Generate signed upload URL — path has NO userId
  const storagePath = `rooms/${room_id}/${photo_id}.${file_type === 'image/webp' ? 'webp' : 'jpg'}`;

  const { data: signedUrl, error: storageError } = await supabase
    .storage
    .from('photos')
    .createSignedUploadUrl(storagePath);

  if (storageError || !signedUrl) {
    return new Response(JSON.stringify({ error: 'storage error' }), { status: 500 });
  }

  // Pre-register photo record (owner will be linked after upload confirms)
  await supabase.from('photos').insert({
    id: photo_id,
    room_id,
    storage_path: storagePath,
  });

  await supabase.from('photo_owners').insert({
    photo_id,
    owner_id: user.id,
  });

  return new Response(
    JSON.stringify({ signed_url: signedUrl.signedUrl, path: storagePath }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
