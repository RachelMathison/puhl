import { fail } from "../http.ts";
import { teamRoster } from "../queries/roster.ts";

export async function roster(db: D1Database, team: string, season?: string) {
  if (!season || !/^\d+$/.test(season) || !/^\d+$/.test(team))
    return fail(400, "Provide a numeric team ID and subseason");
  const players = await teamRoster(db, season, team);
  if (!players) return fail(404, "Unknown season or team");
  return Response.json({ teamId: team, subseason: season, players });
}
