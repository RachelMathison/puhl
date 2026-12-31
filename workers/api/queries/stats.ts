import { scope } from "./scope.ts";
type Registration = {
  team: string;
  registration: string;
  playerId: number;
  careerId: number;
  position: string;
  captainRole: string | null;
};
export async function getReports(
  db: D1Database,
  season: string,
  ids: string[],
  kind: "players" | "teams",
) {
  const playerMode = kind === "players";
  const field = playerMode
    ? "CASE WHEN s.se_subseason_id=? THEN r.player_stats ELSE po.player_stats END"
    : "r.team_stats";
  const { results } = await db
    .prepare(
      `SELECT ts.se_team_id id,ts.team_season_id ts,${field} payload
    ${scope} JOIN team_seasons ts USING(division_season_id)
    LEFT JOIN team_reports r USING(team_season_id)
    LEFT JOIN playoff_player_reports po USING(team_season_id)
    WHERE l.code='PUHL' AND (s.se_subseason_id=? OR po.se_subseason_id=?)
    AND (?='[]' OR ts.se_team_id IN (SELECT value FROM json_each(?)))
    ORDER BY ts.team_season_id`,
    )
    .bind(
      ...(playerMode ? [season] : []),
      season,
      playerMode ? season : null,
      JSON.stringify(ids),
      JSON.stringify(ids),
    )
    .all<{ id: string; ts: number; payload: string | null }>();
  return results;
}
export async function getIdentities(db: D1Database, teamSeasonIds: number[]) {
  // Resolve manual links at read time, independently of the imported reports.
  const identities = new Map<
    string,
    Omit<Registration, "team" | "registration"> & { sePlayerId: string }
  >();
  const registrations = await db
    .prepare(
      `SELECT ts.se_team_id team, rp.se_player_id registration,
      rp.player_id playerId, pi.career_id careerId, rp.position, rp.captain_role captainRole
      ${scope} JOIN team_seasons ts USING(division_season_id)
      JOIN team_roster rp USING(team_season_id) JOIN player_identities pi USING(player_id)
      WHERE l.code='PUHL' AND ts.team_season_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(teamSeasonIds))
    .all<Registration>();
  for (const { team, registration, ...identity } of registrations.results) {
    identities.set(team + ":" + registration, {
      ...identity,
      sePlayerId: registration,
    });
  }
  return identities;
}
