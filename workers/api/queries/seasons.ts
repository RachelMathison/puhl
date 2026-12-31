import { scope } from "./scope.ts";
export async function listSeasons(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT s.name season,s.se_subseason_id subseason,
      d.name division,ds.se_standings_id tag,ts.se_team_id teamId,t.name team
      ${scope} JOIN team_seasons ts USING(division_season_id) JOIN teams t USING(team_id)
      WHERE l.code='PUHL' ORDER BY s.season_id DESC,d.division_id,t.name`,
    )
    .all<{
      season: string;
      teamId: string;
      team: string;
      subseason: string;
      division: string;
      tag: string | null;
    }>();
  return results;
}
export async function findDivision(db: D1Database, name: string, sub: string) {
  return db
    .prepare(
      `SELECT ds.division_season_id id,r.standings
    ${scope} LEFT JOIN division_reports r USING(division_season_id)
    WHERE l.code='PUHL' AND d.name=? AND s.se_subseason_id=?`,
    )
    .bind(name, sub)
    .first<{ id: number; standings: string | null }>();
}
