CREATE TABLE seasons (
  season_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  se_subseason_id TEXT UNIQUE,
  start_date TEXT,
  end_date TEXT
);

CREATE TABLE divisions (
  division_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

INSERT INTO divisions (name) VALUES ('Competitive'), ('Recreational'), ('Novice');

CREATE TABLE division_seasons (
  division_season_id INTEGER PRIMARY KEY,
  division_id INTEGER NOT NULL REFERENCES divisions,
  season_id INTEGER NOT NULL REFERENCES seasons,
  UNIQUE (division_id, season_id)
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

-- One permanent PUHL identity per person. Names can repeat.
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
  UNIQUE (team_season_id, se_player_id),
  UNIQUE (team_season_id, roster_id)
);

CREATE INDEX roster_players_by_player ON roster_players(player_id);
