-- ============================================================================
-- Shop Steward Cricket: 005_ad_media_storage.sql
-- Backend Storage bucket & metadata table for LED Stadium Advertisements
-- Admin: upload, rename, delete | Scorer: view & push live | Public LED: read
-- Run this in your Supabase SQL Editor.
-- ============================================================================

-- 1. Create public-read Storage bucket for stadium advertisement media
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ad-media',
  'ad-media',
  true,
  157286400, -- 150 MB max per file
  ARRAY[
    'video/mp4',
    'video/quicktime',
    'video/x-m4v',
    'video/webm',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'application/json',
    'text/json'
  ]
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage object RLS policies (Public read for LED/TV & scorers, Admin-only write/delete)
DROP POLICY IF EXISTS "Public can view ad-media objects" ON storage.objects;
CREATE POLICY "Public can view ad-media objects"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'ad-media');

DROP POLICY IF EXISTS "Admins can upload ad-media objects" ON storage.objects;
CREATE POLICY "Admins can upload ad-media objects"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'ad-media' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can update ad-media objects" ON storage.objects;
CREATE POLICY "Admins can update ad-media objects"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'ad-media' AND public.is_admin())
  WITH CHECK (bucket_id = 'ad-media' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can delete ad-media objects" ON storage.objects;
CREATE POLICY "Admins can delete ad-media objects"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'ad-media' AND public.is_admin());

-- 3. Advertisement Media Library table (supports instant rename without re-uploading)
CREATE TABLE IF NOT EXISTS public.ad_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID REFERENCES public.tournaments(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('video', 'animation', 'image')),
  mime_type TEXT NOT NULL DEFAULT '',
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  storage_path TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_media_tournament_created
  ON public.ad_media(tournament_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.ad_media;
CREATE TRIGGER trg_touch_updated_at
  BEFORE UPDATE ON public.ad_media
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 4. RLS on public.ad_media (Admin & Scorer & LED screens can read; ONLY Admin can insert/rename/delete)
ALTER TABLE public.ad_media ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read ad_media" ON public.ad_media;
CREATE POLICY "Public can read ad_media"
  ON public.ad_media FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can insert ad_media" ON public.ad_media;
CREATE POLICY "Admins can insert ad_media"
  ON public.ad_media FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update ad_media" ON public.ad_media;
CREATE POLICY "Admins can update ad_media"
  ON public.ad_media FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete ad_media" ON public.ad_media;
CREATE POLICY "Admins can delete ad_media"
  ON public.ad_media FOR DELETE
  USING (public.is_admin());

-- 5. Enable Realtime on public.ad_media so Scorer controllers stay synced when Admin uploads/renames/deletes
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ad_media'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ad_media;
  END IF;
END $$;
