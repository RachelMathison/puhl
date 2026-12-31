UPDATE leagues SET logo_url='/assets/images/site/puhl_logo.png' WHERE code='PUHL';

ALTER TABLE teams ADD COLUMN short_name TEXT;
UPDATE teams SET short_name='Penguins'
WHERE team_key='penguins' AND league_id=(SELECT league_id FROM leagues WHERE code='PUHL');

CREATE TABLE team_aliases (
  league_id INTEGER NOT NULL,
  team_id INTEGER NOT NULL,
  alias TEXT NOT NULL CHECK (trim(alias) <> ''),
  normalized_alias TEXT NOT NULL CHECK (normalized_alias <> ''),
  PRIMARY KEY (league_id, normalized_alias),
  FOREIGN KEY (league_id,team_id) REFERENCES teams(league_id,team_id)
);
CREATE INDEX team_aliases_by_team ON team_aliases(team_id);

WITH seed(team_key,alias,normalized) AS (VALUES
  ('bushtits','Bush','bush'),
  ('eagles','Eagles','eagles'),
  ('eagles','Spread Eagles','spreadeagles'),
  ('hooters','Hoot','hoot'),
  ('scissor','Scissor Tailed','scissortailed'),
  ('scissor','Scissor','scissor'),
  ('boobies','Boob','boob'),
  ('flamingos','Mingos','mingos'),
  ('flying','V''s','vs'),
  ('penguins','Pens','pens'),
  ('two cans','Cans','cans'),
  ('pigeons','Pigeon','pigeon'),
  ('honkers','Honk','honk')
)
INSERT INTO team_aliases(league_id,team_id,alias,normalized_alias)
SELECT t.league_id,t.team_id,seed.alias,seed.normalized
FROM seed JOIN teams t USING(team_key) JOIN leagues l USING(league_id) WHERE l.code='PUHL';

CREATE TABLE training_calendars (
  league_id INTEGER NOT NULL REFERENCES leagues,
  calendar_key TEXT NOT NULL,
  name TEXT NOT NULL,
  ics_url TEXT NOT NULL,
  site_url TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(league_id,calendar_key)
);

WITH seed(id,name,ics,site,position) AS (VALUES
  ('wsc', 'Winterhawks Ice Center (Beaverton)', 'https://beaverton-hockey-calendar.portland.hockey', 'https://winterhawksskatingcenter.com/registration', 1),
  ('sherwood', 'Sherwood Ice Arena', 'https://sherwood-hockey-calendar.portland.hockey', 'https://www.winterhawksice.com/sherwood-schedule', 2),
  ('mv', 'Mountain View Ice Arena', 'https://mountainview-hockey-calendar.portland.hockey', 'https://15560.ezfacility.com/Sessions?reset=True', 3),
  ('vmc', 'Veterans Memorial Coliseum', 'https://vmc-hockey-calendar.portland.hockey', 'https://wicadulthockey.sportngin.com/page/show/3326613--center-evaluations-and-adult-youth-hockey-skills-class-center-', 4)
)
INSERT INTO training_calendars(league_id,calendar_key,name,ics_url,site_url,sort_order)
SELECT l.league_id,seed.id,seed.name,seed.ics,seed.site,seed.position
FROM seed CROSS JOIN leagues l WHERE l.code='PUHL';
