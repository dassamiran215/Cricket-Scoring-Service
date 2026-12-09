export type UserRole = 'admin' | 'scorer' | 'spectator';

export type MatchFormat = 'T5' | 'T10' | 'T15' | 'T20' | 'ODI' | 'CUSTOM';

export type TournamentStatus = 'upcoming' | 'live' | 'completed';

export type MatchStage = 'league' | 'quarter_final' | 'semi_final' | 'final' | 'friendly';

export type MatchStatus =
  | 'scheduled'
  | 'toss'
  | 'live'
  | 'innings_break'
  | 'completed'
  | 'abandoned';

export type ResultType =
  | 'runs'
  | 'wickets'
  | 'tie'
  | 'super_over'
  | 'no_result'
  | 'abandoned';

export type OverlayLayout = 'compact' | 'tv' | 'full' | 'result';

export type BattingStyle = 'right_hand' | 'left_hand';

export type PlayerRole = 'batsman' | 'bowler' | 'all_rounder' | 'wicket_keeper';

export type ExtraType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye' | 'penalty';

export type WicketType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket'
  | 'retired_hurt'
  | 'retired_out'
  | 'obstructing_field'
  | 'timed_out';

export type MatchEventType =
  | 'four'
  | 'six'
  | 'wicket'
  | 'milestone_50'
  | 'milestone_100'
  | 'maiden'
  | 'over_complete'
  | 'innings_start'
  | 'innings_end'
  | 'match_start'
  | 'match_end'
  | 'retired_hurt'
  | 'retired_out'
  | 'overlay_layout_change';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  phone: string;
  avatar_url: string;
  created_at: string;
  updated_at: string;
}

export interface Tournament {
  id: string;
  name: string;
  short_name: string;
  season: string;
  location: string;
  organizer_name: string;
  match_format: MatchFormat;
  default_overs: number;
  default_max_overs_per_bowler: number;
  wide_runs: number;
  no_ball_runs: number;
  players_per_side: number;
  points_win: number;
  points_tie: number;
  points_no_result: number;
  rules_json: Record<string, unknown>;
  status: TournamentStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Team {
  id: string;
  name: string;
  short_code: string;
  logo_url: string;
  home_village: string;
  primary_color: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Player {
  id: string;
  team_id: string;
  full_name: string;
  jersey_number: number | null;
  batting_style: BattingStyle;
  bowling_style: string;
  role: PlayerRole;
  is_captain: boolean;
  is_wicket_keeper: boolean;
  photo_url: string;
  created_at: string;
  updated_at: string;
}

export interface TournamentTeam {
  id: string;
  tournament_id: string;
  team_id: string;
  group_name: string;
  squad_player_ids: string[];
  is_active: boolean;
  created_at: string;
}

export interface Match {
  id: string;
  tournament_id: string;
  match_number: number;
  stage: MatchStage;
  venue: string;
  scheduled_at: string | null;
  match_format: MatchFormat;
  overs_per_innings: number;
  max_overs_per_bowler: number;
  players_per_side: number;
  team_a_id: string;
  team_b_id: string;
  team_a_playing_xi: string[];
  team_b_playing_xi: string[];
  toss_winner_team_id: string | null;
  toss_decision: 'bat' | 'bowl' | null;
  batting_first_team_id: string | null;
  current_innings_number: number;
  status: MatchStatus;
  winner_team_id: string | null;
  result_type: ResultType | null;
  result_margin: number | null;
  result_summary: string;
  player_of_match_id: string | null;
  scorer_id: string | null;
  active_overlay_layout: OverlayLayout;
  started_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MatchInnings {
  id: string;
  tournament_id: string;
  match_id: string;
  innings_number: number;
  batting_team_id: string;
  bowling_team_id: string;
  total_runs: number;
  wickets: number;
  legal_balls: number;
  extras_total: number;
  extras_wides: number;
  extras_no_balls: number;
  extras_byes: number;
  extras_leg_byes: number;
  extras_penalty: number;
  target_runs: number | null;
  striker_id: string | null;
  non_striker_id: string | null;
  current_bowler_id: string | null;
  is_completed: boolean;
  completion_reason: string;
  created_at: string;
  updated_at: string;
}

export interface MatchDelivery {
  id: string;
  tournament_id: string;
  match_id: string;
  innings_id: string;
  client_delivery_id: string;
  sequence_no: number;
  over_number: number;
  ball_in_over: number;
  is_legal_delivery: boolean;
  striker_id: string;
  non_striker_id: string;
  bowler_id: string;
  runs_off_bat: number;
  extra_type: ExtraType;
  extra_runs: number;
  overthrow_runs: number;
  total_runs: number;
  is_boundary_four: boolean;
  is_boundary_six: boolean;
  is_wicket: boolean;
  wicket_type: WicketType | null;
  dismissed_player_id: string | null;
  fielder_id: string | null;
  new_batsman_id: string | null;
  strike_rotated: boolean;
  is_edited: boolean;
  is_undone: boolean;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BattingScorecardRow {
  id: string;
  tournament_id: string;
  match_id: string;
  innings_id: string;
  player_id: string;
  batting_position: number;
  runs: number;
  balls_faced: number;
  fours: number;
  sixes: number;
  strike_rate: number;
  is_out: boolean;
  is_retired_hurt: boolean;
  dismissal_type: string | null;
  dismissal_text: string;
  bowler_id: string | null;
  fielder_id: string | null;
  is_on_strike: boolean;
  is_at_crease: boolean;
  updated_at: string;
}

export interface BowlingScorecardRow {
  id: string;
  tournament_id: string;
  match_id: string;
  innings_id: string;
  player_id: string;
  bowling_order: number;
  legal_balls: number;
  overs_display: string;
  maidens: number;
  runs_conceded: number;
  wickets: number;
  wides: number;
  no_balls: number;
  fours_conceded: number;
  sixes_conceded: number;
  economy: number;
  is_current_bowler: boolean;
  updated_at: string;
}

export interface TournamentPointRow {
  id: string;
  tournament_id: string;
  team_id: string;
  group_name: string;
  matches_played: number;
  won: number;
  lost: number;
  tied: number;
  no_result: number;
  points: number;
  runs_scored: number;
  balls_faced: number;
  runs_conceded: number;
  balls_bowled: number;
  net_run_rate: number;
  updated_at: string;
}

export interface MatchEvent {
  id: string;
  tournament_id: string;
  match_id: string;
  innings_id: string | null;
  event_type: MatchEventType;
  title: string;
  subtitle: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export type AdMediaType = 'video' | 'animation' | 'image';

export interface AdMediaItem {
  id: string;
  tournament_id: string | null;
  title: string;
  media_type: AdMediaType;
  mime_type: string;
  file_size_bytes: number;
  storage_path: string;
  public_url: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
