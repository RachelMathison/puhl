-- Upgrade the original PUHL baseline. Preserve all internal IDs, including on
-- imported databases where season and team ordering differs from the seed.
PRAGMA defer_foreign_keys=ON;
DROP VIEW player_identities;
ALTER TABLE roster_players RENAME TO team_roster;
DROP INDEX roster_players_by_player;
CREATE INDEX team_roster_by_player ON team_roster(player_id);

CREATE TABLE prior_leagues AS SELECT * FROM leagues;
CREATE TABLE prior_divisions AS SELECT * FROM divisions;
CREATE TABLE prior_seasons AS SELECT * FROM seasons;
CREATE TABLE prior_division_seasons AS SELECT * FROM division_seasons;
CREATE TABLE prior_teams AS SELECT * FROM teams;
CREATE TABLE prior_team_seasons AS SELECT * FROM team_seasons;
DROP TABLE team_seasons;
DROP TABLE teams;
DROP TABLE division_seasons;
DROP TABLE seasons;
DROP TABLE divisions;
DROP TABLE leagues;

CREATE TABLE leagues (
  league_id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  logo_url TEXT,
  primary_color TEXT,
  secondary_color TEXT,
  season_revision INTEGER NOT NULL DEFAULT 1,
  code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(code) <> ''),
  name TEXT NOT NULL CHECK (trim(name) <> '')
);

CREATE TABLE divisions (
  division_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues,
  name TEXT NOT NULL,
  division_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (league_id, division_key),
  UNIQUE (league_id, name),
  UNIQUE (league_id, division_id)
);

CREATE TABLE seasons (
  season_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues,
  name TEXT NOT NULL,
  season_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','active','archived')),
  regular_season_games INTEGER CHECK(regular_season_games BETWEEN 1 AND 999),
  updated_at TEXT,
  updated_by TEXT,
  se_playoff_subseason_id TEXT,
  se_subseason_id TEXT,
  start_date TEXT,
  end_date TEXT,
  CHECK(start_date IS NULL OR end_date IS NULL OR start_date <= end_date),
  UNIQUE (league_id,season_key),
  UNIQUE (league_id,se_playoff_subseason_id),
  UNIQUE (league_id, name),
  UNIQUE (league_id, se_subseason_id),
  UNIQUE (league_id, season_id)
);

CREATE UNIQUE INDEX one_active_season ON seasons(league_id) WHERE status='active';

CREATE TABLE division_seasons (
  division_season_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL,
  division_id INTEGER NOT NULL,
  season_id INTEGER NOT NULL,
  se_standings_id TEXT,
  champion_team_season_id INTEGER,
  championship_game_id INTEGER,
  UNIQUE (league_id, division_season_id),
  UNIQUE (division_id, season_id),
  FOREIGN KEY (division_season_id, champion_team_season_id) REFERENCES team_seasons(division_season_id, team_season_id),
  FOREIGN KEY (division_season_id, championship_game_id) REFERENCES games(division_season_id, game_id),
  FOREIGN KEY (league_id, division_id) REFERENCES divisions (league_id, division_id),
  FOREIGN KEY (league_id, season_id) REFERENCES seasons (league_id, season_id)
);

CREATE TABLE teams (
  team_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues,
  team_key TEXT NOT NULL,
  name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  se_name TEXT NOT NULL,
  abbreviation TEXT,
  logo_url TEXT,
  primary_color TEXT,
  secondary_color TEXT,
  UNIQUE(league_id,team_id),
  UNIQUE(league_id,team_key)
);

CREATE TABLE team_seasons (
  team_season_id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL,
  division_season_id INTEGER NOT NULL,
  team_id INTEGER NOT NULL,
  se_team_id TEXT NOT NULL,
  se_calendar_tag TEXT,
  FOREIGN KEY (league_id,team_id) REFERENCES teams(league_id,team_id),
  FOREIGN KEY (league_id,division_season_id) REFERENCES division_seasons(league_id,division_season_id),
  UNIQUE (division_season_id,se_calendar_tag),
  UNIQUE (division_season_id, team_id),
  UNIQUE (division_season_id, se_team_id),
  UNIQUE (division_season_id, team_season_id)
);


INSERT INTO leagues(league_id,slug,code,name,primary_color)
SELECT league_id,lower(code),code,name,CASE WHEN code='PUHL' THEN '#68b24a' END FROM prior_leagues;
INSERT INTO divisions(division_id,league_id,name,division_key,sort_order)
SELECT division_id,league_id,name,CASE name WHEN 'Competitive' THEN 'comp' WHEN 'Recreational' THEN 'rec'
  WHEN 'Novice' THEN 'novice' ELSE 'division_'||division_id END,division_id FROM prior_divisions;
INSERT INTO seasons(season_id,league_id,name,season_key,se_subseason_id,start_date,end_date)
SELECT season_id,league_id,name,'season_'||season_id,se_subseason_id,start_date,end_date FROM prior_seasons;
INSERT INTO division_seasons(division_season_id,league_id,division_id,season_id)
SELECT division_season_id,league_id,division_id,season_id FROM prior_division_seasons;

-- Existing teams must have an unambiguous league. Conflicts abort the migration.
INSERT INTO teams(team_id,league_id,team_key,name,display_name,se_name)
SELECT DISTINCT t.team_id,ds.league_id,'team_'||t.team_id,t.name,t.name,t.name
FROM prior_teams t LEFT JOIN prior_team_seasons ts USING(team_id)
LEFT JOIN prior_division_seasons ds USING(division_season_id);
INSERT INTO team_seasons(team_season_id,league_id,division_season_id,team_id,se_team_id)
SELECT ts.team_season_id,ds.league_id,ts.division_season_id,ts.team_id,ts.se_team_id
FROM prior_team_seasons ts JOIN division_seasons ds USING(division_season_id);

CREATE TABLE puhl_catalog(seed_id INTEGER PRIMARY KEY,team_key TEXT,name TEXT,display_name TEXT,se_name TEXT,abbreviation TEXT,logo_url TEXT);
INSERT INTO puhl_catalog VALUES
  (1, 'bushtits', 'Bushtits', 'Bushtits', 'Bushtits', 'BUSH', '/assets/images/teams/bushtits.png'),
  (2, 'eagles', 'Eagles', 'Spread Eagles', 'Spread Eagles', 'EAGL', '/assets/images/teams/eagles.png'),
  (3, 'hooters', 'Hooters', 'Hooters', 'Hooters', 'HOOT', '/assets/images/teams/hooters.png'),
  (4, 'shags', 'Imperial Shags', 'Imperial Shags', 'Shags', 'SHAG', '/assets/images/teams/shags.png'),
  (5, 'boobies', 'Boobies', 'Boobies', 'Boobies', 'BOOB', '/assets/images/teams/boobies.png'),
  (6, 'coqs', 'Golden Coqs', 'Golden Coqs', 'Golden Coqs', 'COQ', '/assets/images/teams/coqs.png'),
  (7, 'flamingos', 'Flamingos', 'Flamingos', 'Flamingos', 'MINGO', '/assets/images/teams/flamingos.png'),
  (8, 'flying', 'Flying V''s', 'Flying V''s', 'Flying V''s', 'FLYV', '/assets/images/teams/flying_vs.png'),
  (9, 'penguins', 'Penguins', 'Chinstrap Penguins', 'Chinstrap Penguins', 'PENS', '/assets/images/teams/penguins.png'),
  (10, 'two cans', 'Two Cans', 'Two Cans', 'Two Cans', 'CANS', '/assets/images/teams/two-cans.png'),
  (11, 'pigeons', 'Pigeons', 'Pigeons', 'Pigeons', 'PIGN', '/assets/images/teams/pigeons.png'),
  (12, 'honkers', 'Honkers', 'Honkers', 'Honkers', 'HONK', '/assets/images/teams/honkers.png'),
  (13, 'scissor', 'Scissor Tailed', 'Scissor Tailed Flycatchers', 'Scissor Tailed', 'STF', '/assets/images/teams/scissor.png');

UPDATE teams AS t SET team_key=c.team_key, display_name=c.display_name,se_name=c.se_name,
 abbreviation=c.abbreviation,logo_url=c.logo_url FROM puhl_catalog c
WHERE t.league_id=(SELECT league_id FROM leagues WHERE code='PUHL') AND t.name=c.name;
INSERT INTO teams(league_id,team_key,name,display_name,se_name,abbreviation,logo_url)
SELECT l.league_id,c.team_key,c.name,c.display_name,c.se_name,c.abbreviation,c.logo_url
FROM puhl_catalog c CROSS JOIN leagues l WHERE l.code='PUHL'
ON CONFLICT(league_id,team_key) DO NOTHING;

WITH initial(season_key,name,status,sub,playoff,games) AS (VALUES
 ('fall_2026','Fall 2026','archived','964738','966525',NULL),
 ('spring_2027','Spring 2027','active','969992',NULL,14))
INSERT INTO seasons(league_id,season_key,name,status,se_subseason_id,se_playoff_subseason_id,regular_season_games)
SELECT league_id,season_key,i.name,status,sub,playoff,games FROM initial i CROSS JOIN leagues WHERE code='PUHL'
ON CONFLICT(league_id,se_subseason_id) DO UPDATE SET season_key=excluded.season_key,status=excluded.status,
 se_playoff_subseason_id=excluded.se_playoff_subseason_id,regular_season_games=excluded.regular_season_games;

CREATE TABLE puhl_divisions(seed_id INTEGER PRIMARY KEY,season_key TEXT,division_key TEXT,standings TEXT);
INSERT INTO puhl_divisions VALUES
 (1,'fall_2026','comp','9565189'),(2,'fall_2026','rec','9565190'),(3,'fall_2026','novice','9565195'),
 (4,'spring_2027','comp','9697081'),(5,'spring_2027','novice','9697091'),(6,'spring_2027','rec','9697086');
INSERT INTO division_seasons(league_id,division_id,season_id,se_standings_id)
SELECT l.league_id,d.division_id,s.season_id,p.standings FROM leagues l JOIN seasons s USING(league_id)
 JOIN divisions d USING(league_id) JOIN puhl_divisions p USING(season_key,division_key) WHERE l.code='PUHL'
ON CONFLICT(division_id,season_id) DO UPDATE SET se_standings_id=excluded.se_standings_id;

-- Verified using team_instance_id on each SportsEngine /page/show/{tag}.
WITH season_teams(division_ref,team_ref,external_id,calendar_tag) AS (VALUES
  (1, 1, '10598437', '9565373'),
  (1, 2, '10598436', '9565372'),
  (1, 3, '10598438', '9565374'),
  (1, 4, '10598435', '9565371'),
  (2, 5, '10598440', '9565382'),
  (2, 6, '10598442', '9565384'),
  (2, 7, '10598441', '9565383'),
  (2, 8, '10598443', '9565385'),
  (3, 9, '10598445', '9565398'),
  (3, 10, '10598444', '9565397'),
  (3, 11, '10598447', '9565400'),
  (3, 12, '10598446', '9565399'),
  (4, 1, '10707408', '9697082'),
  (4, 2, '10707409', '9697083'),
  (4, 3, '10707410', '9697084'),
  (4, 4, '10707411', '9697085'),
  (4, 13, '10707430', '9697096'),
  (6, 5, '10707412', '9697087'),
  (6, 6, '10707413', '9697088'),
  (6, 7, '10707414', '9697089'),
  (6, 8, '10707415', '9697090'),
  (5, 9, '10707416', '9697092'),
  (5, 12, '10707417', '9697093'),
  (5, 11, '10707418', '9697094'),
  (5, 10, '10707419', '9697095')
)
INSERT INTO team_seasons(league_id,division_season_id,team_id,se_team_id,se_calendar_tag)
SELECT l.league_id,ds.division_season_id,t.team_id,x.external_id,x.calendar_tag
FROM season_teams x JOIN puhl_catalog c ON c.seed_id=x.team_ref
JOIN puhl_divisions p ON p.seed_id=x.division_ref JOIN leagues l ON l.code='PUHL'
JOIN teams t ON t.league_id=l.league_id AND t.team_key=c.team_key
JOIN seasons s ON s.league_id=l.league_id AND s.season_key=p.season_key
JOIN divisions d ON d.league_id=l.league_id AND d.division_key=p.division_key
JOIN division_seasons ds ON ds.division_id=d.division_id AND ds.season_id=s.season_id
WHERE true ON CONFLICT(division_season_id,team_id) DO UPDATE SET se_calendar_tag=excluded.se_calendar_tag;

WITH finals(external_team,external_game) AS (VALUES
 ('10598435','46097383'),('10598442','46097391'),('10598445','46105313'))
UPDATE division_seasons AS ds SET champion_team_season_id=ts.team_season_id,championship_game_id=g.game_id
FROM finals f JOIN team_seasons ts ON ts.se_team_id=f.external_team JOIN leagues l USING(league_id)
LEFT JOIN games g ON g.se_game_id=f.external_game AND g.division_season_id=ts.division_season_id
WHERE l.code='PUHL' AND ds.division_season_id=ts.division_season_id;

DROP TABLE puhl_catalog;
DROP TABLE puhl_divisions;
DROP TABLE prior_leagues;
DROP TABLE prior_divisions;
DROP TABLE prior_seasons;
DROP TABLE prior_division_seasons;
DROP TABLE prior_teams;
DROP TABLE prior_team_seasons;

-- Automatic name matches stay within one league. Explicit player IDs and links span leagues.
CREATE VIEW player_identities AS
WITH RECURSIVE
cleaned(player_id, league_id, name) AS (
  SELECT player_id, ts.league_id, lower(trim(replace(replace(replace(roster_name,
    char(9),' '),char(10),' '),char(13),' ')))
  FROM team_roster JOIN team_seasons ts USING(team_season_id)
  WHERE player_id IS NOT NULL AND player_id NOT IN (SELECT player_id FROM player_name_exclusions)
  UNION ALL
  SELECT player_id, league_id, replace(name,'  ',' ') FROM cleaned WHERE instr(name,'  ') > 0
),
names AS (
  SELECT player_id, league_id, CASE WHEN substr(name,-3) IN ('(g)','(c)','(a)')
    THEN rtrim(substr(name,1,length(name)-3),' -') ELSE name END AS name_key
  FROM cleaned WHERE instr(name,'  ')=0
),
-- Connect each matching registration to just one representative.
pairs(a,b) AS (
  SELECT player_id, other_player_id FROM player_links
  UNION ALL
  SELECT player_id, min(player_id) OVER (PARTITION BY league_id, name_key)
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

