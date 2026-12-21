import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase, ensureFreshSession } from '../../lib/supabase';
import { generateUuid } from '../../lib/utils';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

type Props = {
  roomId: string;
  userId: string;
  photosPerMember: number;
  locked: boolean;
  onLock: () => Promise<void>;
  locking: boolean;
};

type PhotoEntry = {
  id: string;
  url: string;
  storagePath: string;
  uploading?: boolean;
  error?: string;
};

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function compressImage(file: File): Promise<{ blob: Blob; ext: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = async () => {
      URL.revokeObjectURL(objectUrl);
      const MAX = 2048;
      let { width, height } = img;
      if (width > MAX || height > MAX) {
        if (width > height) { height = Math.round((height * MAX) / width); width = MAX; }
        else { width = Math.round((width * MAX) / height); height = MAX; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      // Try WebP first; fall back to JPEG if browser lacks WebP encoding (e.g. older mobile Safari)
      const webp = await canvasToBlob(canvas, 'image/webp', 0.85);
      if (webp && webp.type === 'image/webp') {
        resolve({ blob: webp, ext: 'webp', mimeType: 'image/webp' });
        return;
      }

      const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      if (jpeg) {
        resolve({ blob: jpeg, ext: 'jpg', mimeType: jpeg.type || 'image/jpeg' });
        return;
      }

      reject(new Error('Image compression failed'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Could not decode image (${file.name})`));
    };
    img.src = objectUrl;
  });
}

export function UploadSection({ roomId, userId, photosPerMember, locked, onLock, locking }: Props) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<PhotoEntry[]>([]);
  const [dragOver, setDragOver] = useState(false);

  // Load existing photos with signed URLs (bucket is private)
  useEffect(() => {
    void (async () => {
      const { data } = await supabase
        .from('photo_owners')
        .select('photo_id, photos!inner(id, storage_path, room_id)')
        .eq('owner_id', userId);
      if (!data) return;

      const rawData = data as unknown as Array<{ photo_id: string; photos: { id: string; storage_path: string; room_id: string } }>;
      const roomPhotos = rawData.filter((d) => d.photos.room_id === roomId);
      if (roomPhotos.length === 0) {
        setPhotos([]);
        return;
      }

      const paths = roomPhotos.map((d) => d.photos.storage_path);
      const { data: signedData } = await supabase.storage.from('photos').createSignedUrls(paths, 3600);
      const urlMap = new Map<string, string>();
      (signedData ?? []).forEach((s) => {
        if (s.signedUrl && s.path != null) urlMap.set(s.path, s.signedUrl);
      });

      const entries: PhotoEntry[] = roomPhotos.map((d) => ({
        id: d.photo_id,
        storagePath: d.photos.storage_path,
        url: urlMap.get(d.photos.storage_path) ?? '',
      }));
      setPhotos(entries);
    })();
  }, [userId, roomId]);

  const uploadFile = async (file: File) => {
    if (photos.filter(p => !p.error).length >= photosPerMember) return;
    const photoId = generateUuid();
    const previewUrl = URL.createObjectURL(file);
    setPhotos((prev) => [...prev, { id: photoId, url: previewUrl, storagePath: '', uploading: true }]);

    let uploadedStoragePath = '';
    let insertedPhoto = false;

    try {
      const hasSession = await ensureFreshSession();
      if (!hasSession) throw new Error('Session expired — please sign in again.');

      const { blob, ext, mimeType } = await compressImage(file);
      const storagePath = `rooms/${roomId}/${photoId}.${ext}`;

      // Upload via Supabase Storage directly (bypassing edge function for simplicity during dev)
      const { error: upErr } = await supabase.storage
        .from('photos')
        .upload(storagePath, blob, { contentType: mimeType, upsert: false });

      if (upErr) throw upErr;
      uploadedStoragePath = storagePath;

      // Register in DB
      const { error: photoErr } = await supabase.from('photos').insert({
        id: photoId,
        room_id: roomId,
        storage_path: storagePath,
      });
      if (photoErr) throw photoErr;
      insertedPhoto = true;

      const { error: ownerErr } = await supabase
        .from('photo_owners')
        .insert({ photo_id: photoId, owner_id: userId });
      if (ownerErr) throw ownerErr;

      setPhotos((prev) =>
        prev.map((p) => p.id === photoId ? { ...p, uploading: false, storagePath } : p)
      );
    } catch (err: unknown) {
      // Clean up partial artifacts if an intermediate step failed
      if (insertedPhoto) {
        await supabase.from('photos').delete().eq('id', photoId);
      }
      if (uploadedStoragePath) {
        await supabase.storage.from('photos').remove([uploadedStoragePath]);
      }

      const msg = err instanceof Error
        ? err.message
        : (typeof err === 'object' && err !== null && 'message' in err && typeof (err as { message: unknown }).message === 'string')
          ? (err as { message: string }).message
          : 'Upload failed';

      setPhotos((prev) =>
        prev.map((p) => p.id === photoId ? { ...p, uploading: false, error: msg } : p)
      );
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files) return;
    const good = photos.filter(p => !p.error);
    const remaining = photosPerMember - good.length;
    Array.from(files).slice(0, remaining).forEach((f) => { void uploadFile(f); });
  };

  const removePhoto = async (entry: PhotoEntry) => {
    setPhotos((prev) => prev.filter((p) => p.id !== entry.id));
    if (entry.storagePath) {
      await supabase.storage.from('photos').remove([entry.storagePath]);
    }
    await supabase.from('photo_owners').delete().eq('photo_id', entry.id);
    await supabase.from('photos').delete().eq('id', entry.id);
  };

  const goodPhotos = photos.filter(p => !p.error);
  const isUploading = photos.some(p => p.uploading);
  const canLock = goodPhotos.length === photosPerMember && !isUploading;

  if (locked) {
    return (
      <Card>
        <div className="py-4 text-center">
          <div className="mb-2">
            {/* Lock icon */}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mx-auto h-8 w-8" style={{ color: 'var(--color-accent)' }}>
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          </div>
          <h3 className="font-semibold" style={{ color: 'var(--color-ink)' }}>{t('upload.locked_title')}</h3>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-muted)' }}>{t('upload.locked_body')}</p>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="mb-4 flex items-center gap-3">
        <h3 className="font-semibold" style={{ color: 'var(--color-ink)' }}>
          {t('upload.title')} ({goodPhotos.length}/{photosPerMember})
        </h3>
        {goodPhotos.length > 0 && (
          <div className="flex-1 overflow-hidden rounded-full" style={{ height: 6, backgroundColor: 'var(--color-line)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${(goodPhotos.length / photosPerMember) * 100}%`,
                backgroundColor: 'var(--color-accent)',
              }}
            />
          </div>
        )}
      </div>

      {/* Grid */}
      {photos.length > 0 && (
        <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((photo) => (
            <div
              key={photo.id}
              className="relative aspect-square overflow-hidden rounded-btn"
              style={{ backgroundColor: 'var(--color-line)' }}
            >
              <img src={photo.url} alt="" className="h-full w-full object-cover" />
              {photo.uploading && (
                <div className="absolute inset-0 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" />
                </div>
              )}
              {photo.error && (
                <div className="absolute inset-0 flex items-center justify-center" style={{ backgroundColor: 'rgba(192,80,59,0.8)' }}>
                  <span className="text-xs text-white">✗</span>
                </div>
              )}
              {!photo.uploading && (
                <button
                  onClick={() => { void removePhoto(photo); }}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white"
                  style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}
                  aria-label="Remove"
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Upload errors */}
      {photos.some((p) => p.error) && (
        <div
          className="mb-4 rounded-btn border p-3 text-xs"
          style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
        >
          {photos.find((p) => p.error)?.error}
        </div>
      )}

      {/* Drop zone */}
      {goodPhotos.length < photosPerMember && (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); }}
          onClick={() => fileRef.current?.click()}
          className="mb-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed p-8 transition-colors"
          style={{ borderColor: dragOver ? 'var(--color-accent)' : 'var(--color-line)' }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-8 w-8" style={{ color: 'var(--color-muted)' }}>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
          <p className="text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
            {t('upload.drop_or_click')}
          </p>
          <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
            {t('upload.remaining', { count: photosPerMember - goodPhotos.length })}
          </p>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <Button
        className="w-full"
        size="lg"
        disabled={!canLock}
        loading={locking}
        onClick={() => { void onLock(); }}
      >
        {t('upload.lock_btn')}
      </Button>
      {!canLock && goodPhotos.length < photosPerMember && (
        <p className="mt-2 text-center text-xs" style={{ color: 'var(--color-muted)' }}>
          {t('upload.need_more', { need: photosPerMember - goodPhotos.length })}
        </p>
      )}
    </Card>
  );
}
