-- ============================================================================
-- CricPulse: 001_initial_schema.sql
-- Complete PostgreSQL / Supabase schema for multi-tournament cricket scoring
-- Run this first in your Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. PROFILES (extends auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'spectator' CHECK (role IN ('admin', 'scorer', 'spectator')),
  phone TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);

-- ----------------------------------------------------------------------------
-- 2. TOURNAMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tournaments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  short_name TEXT NOT NULL DEFAULT '',
  season TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  organizer_name TEXT NOT NULL DEFAULT '',
  match_format TEXT NOT NULL DEFAULT 'T10' CHECK (match_format IN ('T5', 'T10', 'T15', 'T20', 'ODI', 'CUSTOM')),
  default_overs INTEGER NOT NULL DEFAULT 10 CHECK (default_overs BETWEEN 1 AND 50),
  default_max_overs_per_bowler INTEGER NOT NULL DEFAULT 2 CHECK (default_max_overs_per_bowler BETWEEN 1 AND 10),
  wide_runs INTEGER NOT NULL DEFAULT 1 CHECK (wide_runs BETWEEN 1 AND 2),
  no_ball_runs INTEGER NOT NULL DEFAULT 1 CHECK (no_ball_runs BETWEEN 1 AND 2),
  players_per_side INTEGER NOT NULL DEFAULT 11 CHECK (players_per_side BETWEEN 2 AND 11),
  points_win INTEGER NOT NULL DEFAULT 2,
  points_tie INTEGER NOT NULL DEFAULT 1,
  points_no_result INTEGER NOT NULL DEFAULT 1,
  rules_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'live', 'completed')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournaments_status ON public.tournaments(status);
CREATE INDEX IF NOT EXISTS idx_tournaments_created_by ON public.tournaments(created_by);

-- ----------------------------------------------------------------------------
-- 3. TEAMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  short_code TEXT NOT NULL CHECK (char_length(short_code) BETWEEN 2 AND 6),
  logo_url TEXT DEFAULT '',
  home_village TEXT DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#84cc16',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teams_name ON public.teams(name);

-- ----------------------------------------------------------------------------
-- 4. PLAYERS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  jersey_number INTEGER CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 999)),
  batting_style TEXT NOT NULL DEFAULT 'right_hand' CHECK (batting_style IN ('right_hand', 'left_hand')),
  bowling_style TEXT NOT NULL DEFAULT 'none',
  role TEXT NOT NULL DEFAULT 'all_rounder' CHECK (role IN ('batsman', 'bowler', 'all_rounder', 'wicket_keeper')),
  is_captain BOOLEAN NOT NULL DEFAULT FALSE,
  is_wicket_keeper BOOLEAN NOT NULL DEFAULT FALSE,
  photo_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_team_id ON public.players(team_id);

-- ----------------------------------------------------------------------------
-- 5. TOURNAMENT TEAMS (multi-tournament isolation & squad registration)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tournament_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  group_name TEXT NOT NULL DEFAULT 'Group A',
  squad_player_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_teams_tournament ON public.tournament_teams(tournament_id);
CREATE INDEX IF NOT EXISTS idx_tournament_teams_team ON public.tournament_teams(team_id);

-- ----------------------------------------------------------------------------
-- 6. MATCHES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_number INTEGER NOT NULL DEFAULT 1,
  stage TEXT NOT NULL DEFAULT 'league' CHECK (stage IN ('league', 'quarter_final', 'semi_final', 'final', 'friendly')),
  venue TEXT NOT NULL DEFAULT '',
  scheduled_at TIMESTAMPTZ,
  match_format TEXT NOT NULL DEFAULT 'T10' CHECK (match_format IN ('T5', 'T10', 'T15', 'T20', 'ODI', 'CUSTOM')),
  overs_per_innings INTEGER NOT NULL DEFAULT 10 CHECK (overs_per_innings BETWEEN 1 AND 50),
  max_overs_per_bowler INTEGER NOT NULL DEFAULT 2 CHECK (max_overs_per_bowler BETWEEN 1 AND 10),
  players_per_side INTEGER NOT NULL DEFAULT 11 CHECK (players_per_side BETWEEN 2 AND 11),
  team_a_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  team_b_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  team_a_playing_xi UUID[] NOT NULL DEFAULT '{}'::uuid[],
  team_b_playing_xi UUID[] NOT NULL DEFAULT '{}'::uuid[],
  toss_winner_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  toss_decision TEXT CHECK (toss_decision IN ('bat', 'bowl')),
  batting_first_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  current_innings_number INTEGER NOT NULL DEFAULT 1 CHECK (current_innings_number BETWEEN 1 AND 4),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'toss', 'live', 'innings_break', 'completed', 'abandoned')),
  winner_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  result_type TEXT CHECK (result_type IN ('runs', 'wickets', 'tie', 'super_over', 'no_result', 'abandoned')),
  result_margin INTEGER,
  result_summary TEXT DEFAULT '',
  player_of_match_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  scorer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  active_overlay_layout TEXT NOT NULL DEFAULT 'tv' CHECK (active_overlay_layout IN ('compact', 'tv', 'full', 'result')),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (team_a_id <> team_b_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_tournament_id ON public.matches(tournament_id);
CREATE INDEX IF NOT EXISTS idx_matches_status ON public.matches(status);
CREATE INDEX IF NOT EXISTS idx_matches_scheduled_at ON public.matches(scheduled_at);

-- ----------------------------------------------------------------------------
-- 7. MATCH INNINGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_innings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_number INTEGER NOT NULL CHECK (innings_number BETWEEN 1 AND 4),
  batting_team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  bowling_team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  wickets INTEGER NOT NULL DEFAULT 0 CHECK (wickets >= 0 AND wickets <= 10),
  legal_balls INTEGER NOT NULL DEFAULT 0 CHECK (legal_balls >= 0),
  extras_total INTEGER NOT NULL DEFAULT 0 CHECK (extras_total >= 0),
  extras_wides INTEGER NOT NULL DEFAULT 0 CHECK (extras_wides >= 0),
  extras_no_balls INTEGER NOT NULL DEFAULT 0 CHECK (extras_no_balls >= 0),
  extras_byes INTEGER NOT NULL DEFAULT 0 CHECK (extras_byes >= 0),
  extras_leg_byes INTEGER NOT NULL DEFAULT 0 CHECK (extras_leg_byes >= 0),
  extras_penalty INTEGER NOT NULL DEFAULT 0 CHECK (extras_penalty >= 0),
  target_runs INTEGER CHECK (target_runs IS NULL OR target_runs > 0),
  striker_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  non_striker_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  current_bowler_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completion_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, innings_number),
  CHECK (batting_team_id <> bowling_team_id)
);

CREATE INDEX IF NOT EXISTS idx_match_innings_match_id ON public.match_innings(match_id);
CREATE INDEX IF NOT EXISTS idx_match_innings_tournament_id ON public.match_innings(tournament_id);

-- ----------------------------------------------------------------------------
-- 8. MATCH DELIVERIES (event-sourced ball-by-ball ledger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID NOT NULL REFERENCES public.match_innings(id) ON DELETE CASCADE,
  client_delivery_id UUID NOT NULL,
  sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
  over_number INTEGER NOT NULL CHECK (over_number >= 0),
  ball_in_over INTEGER NOT NULL CHECK (ball_in_over BETWEEN 0 AND 6),
  is_legal_delivery BOOLEAN NOT NULL,
  striker_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  non_striker_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  bowler_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  runs_off_bat INTEGER NOT NULL DEFAULT 0 CHECK (runs_off_bat >= 0),
  extra_type TEXT NOT NULL DEFAULT 'none' CHECK (extra_type IN ('none', 'wide', 'no_ball', 'bye', 'leg_bye', 'penalty')),
  extra_runs INTEGER NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
  overthrow_runs INTEGER NOT NULL DEFAULT 0 CHECK (overthrow_runs >= 0),
  total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  is_boundary_four BOOLEAN NOT NULL DEFAULT FALSE,
  is_boundary_six BOOLEAN NOT NULL DEFAULT FALSE,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type TEXT CHECK (
    wicket_type IS NULL OR wicket_type IN (
      'bowled', 'caught', 'lbw', 'run_out', 'stumped',
      'hit_wicket', 'retired_hurt', 'retired_out',
      'obstructing_field', 'timed_out'
    )
  ),
  dismissed_player_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  fielder_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  new_batsman_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  strike_rotated BOOLEAN NOT NULL DEFAULT FALSE,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  is_undone BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (innings_id, client_delivery_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_deliveries_active_sequence
  ON public.match_deliveries(innings_id, sequence_no)
  WHERE is_undone = FALSE;

CREATE INDEX IF NOT EXISTS idx_deliveries_innings_seq ON public.match_deliveries(innings_id, sequence_no);
CREATE INDEX IF NOT EXISTS idx_deliveries_match_id ON public.match_deliveries(match_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_tournament_id ON public.match_deliveries(tournament_id);

-- ----------------------------------------------------------------------------
-- 9. BATTING SCORECARDS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.batting_scorecards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID NOT NULL REFERENCES public.match_innings(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  batting_position INTEGER NOT NULL DEFAULT 1,
  runs INTEGER NOT NULL DEFAULT 0 CHECK (runs >= 0),
  balls_faced INTEGER NOT NULL DEFAULT 0 CHECK (balls_faced >= 0),
  fours INTEGER NOT NULL DEFAULT 0 CHECK (fours >= 0),
  sixes INTEGER NOT NULL DEFAULT 0 CHECK (sixes >= 0),
  strike_rate NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  is_out BOOLEAN NOT NULL DEFAULT FALSE,
  is_retired_hurt BOOLEAN NOT NULL DEFAULT FALSE,
  dismissal_type TEXT,
  dismissal_text TEXT DEFAULT 'not out',
  bowler_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  fielder_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  is_on_strike BOOLEAN NOT NULL DEFAULT FALSE,
  is_at_crease BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (innings_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_batting_scorecards_innings ON public.batting_scorecards(innings_id, batting_position);
CREATE INDEX IF NOT EXISTS idx_batting_scorecards_tournament_player ON public.batting_scorecards(tournament_id, player_id);

-- ----------------------------------------------------------------------------
-- 10. BOWLING SCORECARDS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bowling_scorecards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID NOT NULL REFERENCES public.match_innings(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  bowling_order INTEGER NOT NULL DEFAULT 1,
  legal_balls INTEGER NOT NULL DEFAULT 0 CHECK (legal_balls >= 0),
  overs_display TEXT NOT NULL DEFAULT '0.0',
  maidens INTEGER NOT NULL DEFAULT 0 CHECK (maidens >= 0),
  runs_conceded INTEGER NOT NULL DEFAULT 0 CHECK (runs_conceded >= 0),
  wickets INTEGER NOT NULL DEFAULT 0 CHECK (wickets >= 0),
  wides INTEGER NOT NULL DEFAULT 0 CHECK (wides >= 0),
  no_balls INTEGER NOT NULL DEFAULT 0 CHECK (no_balls >= 0),
  fours_conceded INTEGER NOT NULL DEFAULT 0 CHECK (fours_conceded >= 0),
  sixes_conceded INTEGER NOT NULL DEFAULT 0 CHECK (sixes_conceded >= 0),
  economy NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  is_current_bowler BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (innings_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_bowling_scorecards_innings ON public.bowling_scorecards(innings_id, bowling_order);
CREATE INDEX IF NOT EXISTS idx_bowling_scorecards_tournament_player ON public.bowling_scorecards(tournament_id, player_id);

-- ----------------------------------------------------------------------------
-- 11. TOURNAMENT POINTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tournament_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  group_name TEXT NOT NULL DEFAULT 'Group A',
  matches_played INTEGER NOT NULL DEFAULT 0,
  won INTEGER NOT NULL DEFAULT 0,
  lost INTEGER NOT NULL DEFAULT 0,
  tied INTEGER NOT NULL DEFAULT 0,
  no_result INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  runs_scored INTEGER NOT NULL DEFAULT 0,
  balls_faced INTEGER NOT NULL DEFAULT 0,
  runs_conceded INTEGER NOT NULL DEFAULT 0,
  balls_bowled INTEGER NOT NULL DEFAULT 0,
  net_run_rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_points_ranking ON public.tournament_points(tournament_id, points DESC, net_run_rate DESC);

-- ----------------------------------------------------------------------------
-- 12. MATCH EVENTS (broadcast overlay animations & timeline highlights)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID REFERENCES public.match_innings(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'four', 'six', 'wicket', 'milestone_50', 'milestone_100',
      'maiden', 'over_complete', 'innings_start', 'innings_end',
      'match_start', 'match_end', 'retired_hurt', 'retired_out',
      'overlay_layout_change'
    )
  ),
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_events_match_created ON public.match_events(match_id, created_at DESC);
