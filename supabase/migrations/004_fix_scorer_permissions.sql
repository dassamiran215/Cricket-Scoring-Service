-- ============================================================================
-- Shop Steward Cricket: 004_fix_scorer_permissions.sql
-- Fixes "new row violates row-level security policy for table match_deliveries"
-- when a Scorer scores a match that was created by an Admin.
-- Run this in your Supabase SQL Editor if you have existing locked matches.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_score_match(p_match_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.matches m
    JOIN public.profiles p ON p.id = auth.uid()
    WHERE m.id = p_match_id
      AND (
        p.role = 'admin'
        OR (
          p.role = 'scorer'
          AND (
            m.scorer_id IS NULL
            OR m.scorer_id = auth.uid()
            OR m.created_by = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.profiles sp
              WHERE sp.id = m.scorer_id AND sp.role = 'admin'
            )
          )
        )
      )
  );
$$;

-- Unlock any existing matches whose scorer_id was accidentally defaulted to an admin
UPDATE public.matches
SET scorer_id = NULL
WHERE scorer_id IN (
  SELECT id FROM public.profiles WHERE role = 'admin'
);
