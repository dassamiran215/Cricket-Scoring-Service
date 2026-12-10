-- ============================================================================
-- Shop Steward Cricket: 006_media_audio_and_realtime.sql
-- 1. Allow custom audio uploads (e.g. No-Ball Siren) in existing ad-media bucket
-- 2. Add public.tournaments to supabase_realtime so Cast/LED screens sync rules updates
-- ============================================================================

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'video/mp4',
  'video/quicktime',
  'video/x-m4v',
  'video/webm',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/json',
  'text/json',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/webm'
]
WHERE id = 'ad-media';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'tournaments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tournaments;
  END IF;
END $$;
