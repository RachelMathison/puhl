ALTER TABLE teams ADD COLUMN default_division_id INTEGER REFERENCES divisions(division_id);

-- Seed a starting point once. Future season edits never write back to teams.
UPDATE teams AS t
SET default_division_id = (
  SELECT ds.division_id
  FROM team_seasons ts
  JOIN division_seasons ds USING (division_season_id)
  JOIN seasons s USING (season_id)
  WHERE ts.team_id = t.team_id AND s.league_id = t.league_id AND s.status = 'active'
);
