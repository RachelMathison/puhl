import { scope } from "./scope.ts";
export type Game = {
  id: string;
  start: string;
  updated: string | null;
  location: string | null;
  away: string;
  home: string;
};
export function latestScoresheet(db: D1Database, id: string) {
  return db
    .prepare(
      `SELECT snap.payload ${scope} JOIN games g USING(division_season_id)
      JOIN game_snapshots snap USING(game_id) WHERE l.code='PUHL' AND g.se_game_id=?
      ORDER BY snap.snapshot_id DESC LIMIT 1`,
    )
    .bind(id)
    .first<{ payload: string }>();
}
export async function finalGames(db: D1Database, divisionId: number) {
  const { results } = await db
    .prepare(
      `SELECT g.se_game_id id,g.start_time start,g.last_synced_at updated,g.location,
    max(CASE WHEN gt.side='away' THEN t.name END) away,max(CASE WHEN gt.side='home' THEN t.name END) home
    FROM games g JOIN game_teams gt USING(game_id) JOIN team_seasons ts USING(team_season_id)
    JOIN teams t USING(team_id) WHERE g.division_season_id=? AND g.status='FINAL'
    GROUP BY g.game_id HAVING count(*)=2 ORDER BY g.start_time`,
    )
    .bind(divisionId)
    .all<Game>();
  return results;
}
