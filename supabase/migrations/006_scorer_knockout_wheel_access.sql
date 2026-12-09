-- ============================================================================
-- Shop Steward Cricket: 006_scorer_knockout_wheel_access.sql
-- Grants both Admin and Scorer roles scoped permission to switch Knockout Mode,
-- open/spin/auto-complete the Knockout Lottery Wheel, and advance rounds
-- without granting Scorers full edit/delete access on tournaments.
-- Run this in your Supabase SQL Editor.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_tournament_knockout_rules(
  p_tournament_id UUID,
  p_knockout JSONB,
  p_format_mode TEXT DEFAULT NULL
)
RETURNS public.tournaments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode TEXT;
  v_tournament public.tournaments;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_or_scorer() THEN
    RAISE EXCEPTION 'Only admins and scorers can access the knockout lottery wheel';
  END IF;

  IF p_knockout IS NULL OR jsonb_typeof(p_knockout) <> 'object' THEN
    RAISE EXCEPTION 'Invalid knockout payload';
  END IF;

  v_mode := COALESCE(
    NULLIF(TRIM(p_format_mode), ''),
    NULLIF(TRIM(p_knockout->>'formatMode'), ''),
    'knockout'
  );

  IF v_mode NOT IN ('league', 'knockout') THEN
    RAISE EXCEPTION 'Invalid tournament formatMode: %', v_mode;
  END IF;

  UPDATE public.tournaments
  SET
    rules_json = COALESCE(rules_json, '{}'::jsonb) || jsonb_build_object(
      'formatMode', v_mode,
      'knockout', p_knockout
    ),
    updated_at = NOW()
  WHERE id = p_tournament_id
  RETURNING * INTO v_tournament;

  IF v_tournament.id IS NULL THEN
    RAISE EXCEPTION 'Tournament not found';
  END IF;

  RETURN v_tournament;
END;
$$;

REVOKE ALL ON FUNCTION public.update_tournament_knockout_rules(UUID, JSONB, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_tournament_knockout_rules(UUID, JSONB, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_tournament_knockout_rules(UUID, JSONB, TEXT) TO authenticated;
