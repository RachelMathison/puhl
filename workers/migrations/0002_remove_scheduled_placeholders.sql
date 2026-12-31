-- Remove only unscored PUHL placeholders from the old schedule importer.
-- Leave snapshots, results and all other leagues alone.
CREATE TABLE scheduled_placeholders (game_id INTEGER PRIMARY KEY);
INSERT INTO scheduled_placeholders
SELECT g.game_id FROM games g
JOIN division_seasons ds USING(division_season_id)
JOIN leagues l USING(league_id)
WHERE l.code='PUHL' AND g.status='SCHEDULED' AND g.finalized_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM game_snapshots s WHERE s.game_id=g.game_id)
  AND NOT EXISTS (SELECT 1 FROM game_teams t WHERE t.game_id=g.game_id AND t.score IS NOT NULL);
DELETE FROM game_teams WHERE game_id IN (SELECT game_id FROM scheduled_placeholders);
DELETE FROM games WHERE game_id IN (SELECT game_id FROM scheduled_placeholders);
DROP TABLE scheduled_placeholders;
