-- ============================================================================
-- CricPulse: 002_rls_policies.sql
-- Row Level Security policies and secure role management RPCs.
-- Run this second in your Supabase SQL Editor.
-- ============================================================================

-- Helper functions (SECURITY DEFINER with locked search_path)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_scorer()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'scorer')
  );
$$;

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

CREATE OR REPLACE FUNCTION public.has_any_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin');
$$;

-- One-time atomic bootstrap: allows the first signed-in user to claim admin
-- only if zero admins currently exist in public.profiles.
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_admin_count INTEGER;
  v_profile public.profiles;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

  SELECT COUNT(*) INTO v_admin_count FROM public.profiles WHERE role = 'admin';
  IF v_admin_count > 0 THEN
    RAISE EXCEPTION 'An admin already exists for this workspace';
  END IF;

  UPDATE public.profiles
  SET role = 'admin', updated_at = NOW()
  WHERE id = v_user_id
  RETURNING * INTO v_profile;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'Profile not found for current user';
  END IF;

  RETURN v_profile;
END;
$$;

-- Admin-only role assignment RPC
CREATE OR REPLACE FUNCTION public.set_user_role(target_user_id UUID, new_role TEXT)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can update user roles';
  END IF;

  IF new_role NOT IN ('admin', 'scorer', 'spectator') THEN
    RAISE EXCEPTION 'Invalid role: %', new_role;
  END IF;

  UPDATE public.profiles
  SET role = new_role, updated_at = NOW()
  WHERE id = target_user_id
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

-- ----------------------------------------------------------------------------
-- Enable RLS on all 12 tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_innings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batting_scorecards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bowling_scorecards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_events ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- PROFILES policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view own profile or admin views all" ON public.profiles;
CREATE POLICY "Users can view own profile or admin views all"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users can update own non-role profile fields" ON public.profiles;
CREATE POLICY "Users can update own non-role profile fields"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- TOURNAMENTS policies (public read, admin write)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read tournaments" ON public.tournaments;
CREATE POLICY "Public can read tournaments"
  ON public.tournaments FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins can insert tournaments" ON public.tournaments;
CREATE POLICY "Admins can insert tournaments"
  ON public.tournaments FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update tournaments" ON public.tournaments;
CREATE POLICY "Admins can update tournaments"
  ON public.tournaments FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete tournaments" ON public.tournaments;
CREATE POLICY "Admins can delete tournaments"
  ON public.tournaments FOR DELETE
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- TEAMS, PLAYERS, TOURNAMENT_TEAMS policies (public read, admin/scorer write)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read teams" ON public.teams;
CREATE POLICY "Public can read teams" ON public.teams FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins and scorers can manage teams" ON public.teams;
CREATE POLICY "Admins and scorers can manage teams"
  ON public.teams FOR ALL
  USING (public.is_admin_or_scorer())
  WITH CHECK (public.is_admin_or_scorer());

DROP POLICY IF EXISTS "Public can read players" ON public.players;
CREATE POLICY "Public can read players" ON public.players FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins and scorers can manage players" ON public.players;
CREATE POLICY "Admins and scorers can manage players"
  ON public.players FOR ALL
  USING (public.is_admin_or_scorer())
  WITH CHECK (public.is_admin_or_scorer());

DROP POLICY IF EXISTS "Public can read tournament_teams" ON public.tournament_teams;
CREATE POLICY "Public can read tournament_teams" ON public.tournament_teams FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins can manage tournament_teams" ON public.tournament_teams;
CREATE POLICY "Admins can manage tournament_teams"
  ON public.tournament_teams FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- MATCHES policies (public read, admin create/delete, authorized scorer update)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read matches" ON public.matches;
CREATE POLICY "Public can read matches" ON public.matches FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins and scorers can create matches" ON public.matches;
CREATE POLICY "Admins and scorers can create matches"
  ON public.matches FOR INSERT
  WITH CHECK (public.is_admin_or_scorer());

DROP POLICY IF EXISTS "Authorized scorers and admins can update matches" ON public.matches;
CREATE POLICY "Authorized scorers and admins can update matches"
  ON public.matches FOR UPDATE
  USING (public.can_score_match(id))
  WITH CHECK (public.can_score_match(id));

DROP POLICY IF EXISTS "Admins can delete matches" ON public.matches;
CREATE POLICY "Admins can delete matches"
  ON public.matches FOR DELETE
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- INNINGS, DELIVERIES, SCORECARDS, EVENTS policies
-- Public read (for spectators + OBS overlays); authorized match scorer write
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read match_innings" ON public.match_innings;
CREATE POLICY "Public can read match_innings" ON public.match_innings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authorized scorers can manage match_innings" ON public.match_innings;
CREATE POLICY "Authorized scorers can manage match_innings"
  ON public.match_innings FOR ALL
  USING (public.can_score_match(match_id))
  WITH CHECK (public.can_score_match(match_id));

DROP POLICY IF EXISTS "Public can read match_deliveries" ON public.match_deliveries;
CREATE POLICY "Public can read match_deliveries" ON public.match_deliveries FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authorized scorers can manage match_deliveries" ON public.match_deliveries;
CREATE POLICY "Authorized scorers can manage match_deliveries"
  ON public.match_deliveries FOR ALL
  USING (public.can_score_match(match_id))
  WITH CHECK (public.can_score_match(match_id));

DROP POLICY IF EXISTS "Public can read batting_scorecards" ON public.batting_scorecards;
CREATE POLICY "Public can read batting_scorecards" ON public.batting_scorecards FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authorized scorers can manage batting_scorecards" ON public.batting_scorecards;
CREATE POLICY "Authorized scorers can manage batting_scorecards"
  ON public.batting_scorecards FOR ALL
  USING (public.can_score_match(match_id))
  WITH CHECK (public.can_score_match(match_id));

DROP POLICY IF EXISTS "Public can read bowling_scorecards" ON public.bowling_scorecards;
CREATE POLICY "Public can read bowling_scorecards" ON public.bowling_scorecards FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authorized scorers can manage bowling_scorecards" ON public.bowling_scorecards;
CREATE POLICY "Authorized scorers can manage bowling_scorecards"
  ON public.bowling_scorecards FOR ALL
  USING (public.can_score_match(match_id))
  WITH CHECK (public.can_score_match(match_id));

DROP POLICY IF EXISTS "Public can read match_events" ON public.match_events;
CREATE POLICY "Public can read match_events" ON public.match_events FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authorized scorers can manage match_events" ON public.match_events;
CREATE POLICY "Authorized scorers can manage match_events"
  ON public.match_events FOR ALL
  USING (public.can_score_match(match_id))
  WITH CHECK (public.can_score_match(match_id));

-- ----------------------------------------------------------------------------
-- TOURNAMENT POINTS policies (public read, admin/scorer write)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can read tournament_points" ON public.tournament_points;
CREATE POLICY "Public can read tournament_points" ON public.tournament_points FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins and scorers can manage tournament_points" ON public.tournament_points;
CREATE POLICY "Admins and scorers can manage tournament_points"
  ON public.tournament_points FOR ALL
  USING (public.is_admin_or_scorer())
  WITH CHECK (public.is_admin_or_scorer());
