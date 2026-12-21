-- ═══════════════════════════════════════════════════════════════════════════
-- LUMINA — Storage Access Fix
-- Run in Supabase SQL Editor.
-- Allows authenticated users to read photos from the storage bucket.
-- ═══════════════════════════════════════════════════════════════════════════

-- Allow any authenticated user to read objects in the 'photos' bucket
-- (required for createSignedUrls to work for room members)
DROP POLICY IF EXISTS "photos bucket: authenticated read" ON storage.objects;
CREATE POLICY "photos bucket: authenticated read" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'photos');

-- Allow authenticated users to upload to the photos bucket (rooms/* path)
DROP POLICY IF EXISTS "photos bucket: authenticated upload" ON storage.objects;
CREATE POLICY "photos bucket: authenticated upload" ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'photos');

-- Allow owners to delete their own uploads
DROP POLICY IF EXISTS "photos bucket: authenticated delete" ON storage.objects;
CREATE POLICY "photos bucket: authenticated delete" ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'photos' AND auth.uid()::text = (storage.foldername(name))[1]);

-- Verify
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY policyname;
