import { scope } from "./scope.ts";

type RosterEntry = {
  sePlayerId: string | null;
  name: string | null;
  number: string | null;
  position: "skater" | "goalie" | null;
  captainRole: "C" | "A" | null;
};

export async function teamRoster(db: D1Database, season: string, team: string) {
  // Keep the team row when the roster hasn't been published yet.
  const { results } = await db
    .prepare(
      `
    SELECT rp.se_player_id AS sePlayerId, rp.roster_name AS name,
           rp.jersey_number AS number, rp.position, rp.captain_role AS captainRole
    ${scope}
    JOIN team_seasons ts USING (division_season_id)
    LEFT JOIN team_roster rp USING (team_season_id)
    WHERE l.code='PUHL' AND s.se_subseason_id=? AND ts.se_team_id=?
    ORDER BY rp.roster_name COLLATE NOCASE, rp.roster_id
  `,
    )
    .bind(season, team)
    .all<RosterEntry>();
  return results.length ? results.filter((row) => row.name !== null) : null;
}
