import { fail } from "../http.ts";
import { getIdentities, getReports } from "../queries/stats.ts";
import { appendPlayerStats, type PlayerStats } from "../utils/player-stats.ts";
type TeamStats = {
  league: string | null;
  season: string | null;
  teams: unknown[];
};
export async function stats(
  db: D1Database,
  params: URLSearchParams,
  kind: "players" | "teams",
) {
  const season = params.get("subseason");
  if (!season || !/^\d+$/.test(season))
    return fail(400, "Provide a numeric subseason");
  const raw = params.get("team_ids");
  if (raw !== null && !/^\d+(,\d+)*$/.test(raw))
    return fail(400, "Invalid team_ids");
  const ids = raw === null ? [] : [...new Set(raw.split(","))];
  const results = await getReports(db, season, ids, kind);
  if (!results.length || (ids.length && results.length !== ids.length))
    return fail(404, "Unknown season or team");
  const identities =
    kind === "players"
      ? await getIdentities(
          db,
          results.map((row) => row.ts),
        )
      : null;
  const errors: { teamId: string; error: string }[] = [];
  const players: PlayerStats = { skaters: [], goalies: [] };
  const teams: TeamStats = { league: null, season: null, teams: [] };
  for (const row of results.sort(
    (a, b) => ids.indexOf(a.id) - ids.indexOf(b.id),
  )) {
    if (!row.payload) {
      errors.push({ teamId: row.id, error: "Report has not synced" });
      continue;
    }
    if (identities) {
      appendPlayerStats(players, JSON.parse(row.payload), row.id, identities);
    } else {
      const report: TeamStats = JSON.parse(row.payload);
      teams.league ||= report.league;
      teams.season ||= report.season;
      teams.teams.push(...report.teams);
    }
  }
  return Response.json(
    { ...(identities ? players : teams), errors },
    { status: errors.length === results.length ? 503 : 200 },
  );
}
