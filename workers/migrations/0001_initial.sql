-- Initial PUHL schema. Apply only to an empty database.
-- League structure and season registrations

CREATE TABLE leagues (
  league_id INTEGER PRIMARY KEY,
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(code) <> ''),
  name TEXT NOT NULL CHECK (trim(name) <> '')
);

CREATE TABLE divisions (
  division_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues,
  name TEXT NOT NULL,
  UNIQUE (league_id, name),
  UNIQUE (league_id, division_id)
);

CREATE TABLE seasons (
  season_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues,
  name TEXT NOT NULL,
  se_subseason_id TEXT,
  start_date TEXT,
  end_date TEXT,
  UNIQUE (league_id, name),
  UNIQUE (league_id, se_subseason_id),
  UNIQUE (league_id, season_id)
);

CREATE TABLE division_seasons (
  division_season_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL,
  division_id INTEGER NOT NULL,
  season_id INTEGER NOT NULL,
  UNIQUE (division_id, season_id),
  FOREIGN KEY (league_id, division_id) REFERENCES divisions (league_id, division_id),
  FOREIGN KEY (league_id, season_id) REFERENCES seasons (league_id, season_id)
);

CREATE TABLE teams (
  team_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE team_seasons (
  team_season_id INTEGER PRIMARY KEY,
  division_season_id INTEGER NOT NULL REFERENCES division_seasons,
  team_id INTEGER NOT NULL REFERENCES teams,
  se_team_id TEXT,
  UNIQUE (division_season_id, team_id),
  UNIQUE (division_season_id, se_team_id),
  UNIQUE (division_season_id, team_season_id)
);

-- Player IDs are permanent. Career grouping is resolved by player_identities.
CREATE TABLE players (
  player_id INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name TEXT NOT NULL CHECK (trim(display_name) <> '')
);

-- Game stats should reference roster_id so corrections never rewrite game logs.
CREATE TABLE roster_players (
  roster_id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER REFERENCES players(player_id) ON DELETE RESTRICT,
  team_season_id INTEGER NOT NULL REFERENCES team_seasons,
  se_player_id TEXT CHECK (trim(se_player_id) <> ''),
  roster_name TEXT NOT NULL CHECK (trim(roster_name) <> ''),
  jersey_number TEXT,
  profile_url TEXT,
  position TEXT NOT NULL DEFAULT 'skater' CHECK (position IN ('skater','goalie')),
  captain_role TEXT CHECK (captain_role IN ('C','A')),
  UNIQUE (team_season_id, se_player_id),
  UNIQUE (team_season_id, roster_id)
);

CREATE INDEX roster_players_by_player ON roster_players(player_id);

-- Allocate an ID once, preserving it on subsequent roster updates.
CREATE TRIGGER create_roster_player_identity
AFTER INSERT ON roster_players WHEN NEW.player_id IS NULL
BEGIN
  INSERT INTO players(display_name) VALUES (NEW.roster_name);
  UPDATE roster_players SET player_id = last_insert_rowid()
  WHERE roster_id = NEW.roster_id;
END;

CREATE TABLE player_links (
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  other_player_id INTEGER NOT NULL REFERENCES players(player_id),
  linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (player_id, other_player_id),
  CHECK (player_id <> other_player_id)
);
CREATE UNIQUE INDEX unique_player_pair ON player_links (
  min(player_id, other_player_id), max(player_id, other_player_id)
);

-- Opt a registration out of automatic matches when two people share a name.
-- Explicit links still apply.
CREATE TABLE player_name_exclusions (
  player_id INTEGER PRIMARY KEY REFERENCES players(player_id)
);

CREATE VIEW player_identities AS
WITH RECURSIVE
cleaned(player_id, name) AS (
  SELECT player_id, lower(trim(replace(replace(replace(roster_name,
    char(9),' '),char(10),' '),char(13),' ')))
  FROM roster_players
  WHERE player_id IS NOT NULL AND player_id NOT IN (SELECT player_id FROM player_name_exclusions)
  UNION ALL
  SELECT player_id, replace(name,'  ',' ') FROM cleaned WHERE instr(name,'  ') > 0
),
names AS (
  SELECT player_id, CASE WHEN substr(name,-3) IN ('(g)','(c)','(a)')
    THEN rtrim(substr(name,1,length(name)-3),' -') ELSE name END AS name_key
  FROM cleaned WHERE instr(name,'  ')=0
),
-- Connect each matching registration to just one representative.
pairs(a,b) AS (
  SELECT player_id, other_player_id FROM player_links
  UNION ALL
  SELECT player_id, min(player_id) OVER (PARTITION BY name_key)
  FROM names WHERE name_key <> ''
),
edges(a,b) AS (
  SELECT a,b FROM pairs WHERE a<>b
  UNION ALL SELECT b,a FROM pairs WHERE a<>b
),
related(player_id, member_id) AS (
  SELECT player_id, player_id FROM players
  UNION
  SELECT r.player_id, e.b FROM related r JOIN edges e ON e.a=r.member_id
)
SELECT player_id, min(member_id) AS career_id FROM related GROUP BY player_id;

-- Games and statistics
CREATE TABLE games (
  game_id INTEGER PRIMARY KEY,
  se_game_id TEXT UNIQUE,
  division_season_id INTEGER NOT NULL REFERENCES division_seasons,
  start_time TEXT NOT NULL,
  location TEXT,
  game_type TEXT,
  status TEXT NOT NULL,
  result_type TEXT,
  last_synced_at TEXT,
  finalized_at TEXT,
  UNIQUE (division_season_id, game_id)
);

-- Both participants must belong to the game's division and season.
CREATE TABLE game_teams (
  game_team_id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL,
  division_season_id INTEGER NOT NULL,
  team_season_id INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('home', 'away')),
  score INTEGER,
  shots INTEGER,
  pp_goals INTEGER,
  pp_opportunities INTEGER,
  pim INTEGER,
  FOREIGN KEY (division_season_id, game_id) REFERENCES games (division_season_id, game_id),
  FOREIGN KEY (division_season_id, team_season_id) REFERENCES team_seasons (division_season_id, team_season_id),
  UNIQUE (game_id, side),
  UNIQUE (game_id, team_season_id),
  UNIQUE (team_season_id, game_team_id)
);

CREATE TABLE game_periods (
  game_team_id INTEGER NOT NULL REFERENCES game_teams,
  period_type TEXT NOT NULL,
  period INTEGER NOT NULL,
  goals INTEGER,
  shots INTEGER,
  PRIMARY KEY (game_team_id, period_type, period)
);

-- The shared team_season_id keeps each stat line on the correct roster.
CREATE TABLE game_skaters (
  game_team_id INTEGER NOT NULL,
  team_season_id INTEGER NOT NULL,
  roster_id INTEGER NOT NULL,
  jersey_number TEXT,
  goals INTEGER,
  assists INTEGER,
  ppg INTEGER CHECK (ppg >= 0 AND ppg <= goals),
  ppa INTEGER CHECK (ppa >= 0 AND ppa <= assists),
  pim INTEGER,
  gwg INTEGER,
  PRIMARY KEY (game_team_id, roster_id),
  FOREIGN KEY (team_season_id, game_team_id) REFERENCES game_teams (team_season_id, game_team_id),
  FOREIGN KEY (team_season_id, roster_id) REFERENCES roster_players (team_season_id, roster_id)
);

CREATE TABLE game_goalies (
  game_team_id INTEGER NOT NULL,
  team_season_id INTEGER NOT NULL,
  roster_id INTEGER NOT NULL,
  jersey_number TEXT,
  seconds_played INTEGER,
  shots_against INTEGER,
  saves INTEGER,
  decision TEXT,
  PRIMARY KEY (game_team_id, roster_id),
  FOREIGN KEY (team_season_id, game_team_id) REFERENCES game_teams (team_season_id, game_team_id),
  FOREIGN KEY (team_season_id, roster_id) REFERENCES roster_players (team_season_id, roster_id)
);

CREATE INDEX game_skaters_by_roster ON game_skaters(roster_id);
CREATE INDEX game_goalies_by_roster ON game_goalies(roster_id);

CREATE TABLE game_snapshots (
  snapshot_id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL REFERENCES games,
  source_url TEXT,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  content_hash TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  parser_version INTEGER NOT NULL
);

CREATE INDEX game_snapshots_by_game ON game_snapshots(game_id, fetched_at);

-- Official totals include categories and scoring decisions absent from game logs.
CREATE TABLE division_reports (
  division_season_id INTEGER PRIMARY KEY REFERENCES division_seasons,
  se_division_id TEXT NOT NULL UNIQUE,
  standings TEXT NOT NULL CHECK(json_valid(standings)),
  synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE team_reports (
  team_season_id INTEGER PRIMARY KEY REFERENCES team_seasons,
  player_stats TEXT NOT NULL CHECK(json_valid(player_stats)),
  team_stats TEXT NOT NULL CHECK(json_valid(team_stats)),
  synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Playoff reports use a different SportsEngine subseason but the same roster.
CREATE TABLE playoff_player_reports (
  team_season_id INTEGER PRIMARY KEY REFERENCES team_seasons,
  se_subseason_id TEXT NOT NULL,
  player_stats TEXT NOT NULL CHECK(json_valid(player_stats)),
  synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sync_runs (
  run_id INTEGER PRIMARY KEY,
  season_key TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TEXT,
  status TEXT NOT NULL,
  report TEXT
);
CREATE UNIQUE INDEX one_active_sync ON sync_runs(season_key) WHERE status='running';

-- Initial league and permanent divisions
INSERT INTO leagues (code, name) VALUES ('PUHL', 'Portland United Hockey League');
INSERT INTO divisions (league_id, name)
SELECT league_id, 'Competitive' FROM leagues WHERE code='PUHL'
UNION ALL SELECT league_id, 'Recreational' FROM leagues WHERE code='PUHL'
UNION ALL SELECT league_id, 'Novice' FROM leagues WHERE code='PUHL';
