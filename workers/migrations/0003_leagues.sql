-- Preserve IDs while replacing the global name constraints. Existing data is PUHL.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE leagues (
  league_id INTEGER PRIMARY KEY,
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(code) <> ''),
  name TEXT NOT NULL CHECK (trim(name) <> '')
);
INSERT INTO leagues (code, name) VALUES ('PUHL', 'Portland United Hockey League');

CREATE TABLE divisions_new AS
SELECT division_id, (SELECT league_id FROM leagues WHERE code = 'PUHL'), name
FROM divisions;

CREATE TABLE seasons_new AS
SELECT season_id, (SELECT league_id FROM leagues WHERE code = 'PUHL'),
       name, se_subseason_id, start_date, end_date
FROM seasons;

DROP TABLE divisions;
CREATE TABLE divisions (
  division_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues,
  name TEXT NOT NULL,
  UNIQUE (league_id, name),
  UNIQUE (league_id, division_id)
);
INSERT INTO divisions SELECT * FROM divisions_new;
DROP TABLE divisions_new;
DROP TABLE seasons;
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
INSERT INTO seasons SELECT * FROM seasons_new;
DROP TABLE seasons_new;

-- A season and division must belong to the same league.
CREATE TABLE division_seasons_new AS
SELECT division_season_id, d.league_id, division_id, season_id
FROM division_seasons JOIN divisions d USING (division_id);
DROP TABLE division_seasons;
CREATE TABLE division_seasons (
  division_season_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL,
  division_id INTEGER NOT NULL,
  season_id INTEGER NOT NULL,
  UNIQUE (division_id, season_id),
  FOREIGN KEY (league_id, division_id) REFERENCES divisions (league_id, division_id),
  FOREIGN KEY (league_id, season_id) REFERENCES seasons (league_id, season_id)
);
INSERT INTO division_seasons SELECT * FROM division_seasons_new;
DROP TABLE division_seasons_new;
