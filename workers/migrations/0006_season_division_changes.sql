-- Games retain the division at game time. Keep every participant ID and all
-- child stats intact while replacing the reference to the current division.
PRAGMA defer_foreign_keys=ON;
CREATE TABLE saved_game_teams AS SELECT * FROM game_teams;
DROP TABLE game_teams;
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
  FOREIGN KEY (team_season_id) REFERENCES team_seasons (team_season_id),
  UNIQUE (game_id, side),
  UNIQUE (game_id, team_season_id),
  UNIQUE (team_season_id, game_team_id)
);

INSERT INTO game_teams SELECT * FROM saved_game_teams;
DROP TABLE saved_game_teams;

-- Score corrections upsert existing participants even after a team moves.
CREATE TRIGGER check_game_team_division
BEFORE INSERT ON game_teams
WHEN NOT EXISTS (
  SELECT 1 FROM team_seasons
  WHERE team_season_id=NEW.team_season_id AND division_season_id=NEW.division_season_id
) AND NOT EXISTS (
  SELECT 1 FROM game_teams
  WHERE game_id=NEW.game_id AND team_season_id=NEW.team_season_id
    AND division_season_id=NEW.division_season_id AND side=NEW.side
)
BEGIN
  SELECT RAISE(ABORT, 'Team is outside the game division');
END;

CREATE TRIGGER preserve_game_team_identity
BEFORE UPDATE OF game_id, division_season_id, team_season_id ON game_teams
WHEN OLD.game_id<>NEW.game_id OR OLD.division_season_id<>NEW.division_season_id
  OR OLD.team_season_id<>NEW.team_season_id
BEGIN
  SELECT RAISE(ABORT, 'Game participant identity cannot change');
END;
