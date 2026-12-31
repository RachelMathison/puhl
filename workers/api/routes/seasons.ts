import { listSeasons, findDivision } from "../queries/seasons.ts";
import { finalGames } from "../queries/games.ts";
import { calendar } from "../utils/calendar.ts";
import { fail } from "../http.ts";
import { runtime } from "../../config.ts";
import { liveCalendar } from "../utils/live-calendar.ts";
export async function seasons(db: D1Database) {
  const { divisionTags } = await runtime(db);
  const results = await listSeasons(db);
  return Response.json(
    results.map((row) => ({
      ...row,
      tag: row.tag ?? divisionTags[row.subseason]?.[row.division],
    })),
  );
}
export async function divisionReport(
  db: D1Database,
  p: URLSearchParams,
  kind: "standings" | "schedule",
) {
  const standings = kind === "standings";
  const season = p.get("subseason");
  if ((season !== null || standings) && !/^\d+$/.test(season ?? ""))
    return fail(400, "Provide a numeric subseason");
  const tags = p.get(standings ? "team" : "tags");
  if (!tags || !(standings ? /^\d+$/ : /^\d+(,\d+)*$/).test(tags))
    return fail(400, "Invalid division identifier");
  const tag = tags.split(",")[0];
  const { divisionTags, activeSeason } = await runtime(db);
  const sub =
    season ??
    Object.keys(divisionTags).find((key) =>
      Object.values(divisionTags[key]).includes(tag),
    );
  if (!sub) return fail(404, "Unknown division or season");
  const name = Object.keys(divisionTags[sub] ?? {}).find(
    (key) => divisionTags[sub][key] === tag,
  );
  if (!name) return fail(404, "Unknown division or season");
  const division = await findDivision(db, name, sub);
  if (!standings && sub === activeSeason.subseason) {
    const feeds: Record<string, string> = activeSeason.feeds;
    return liveCalendar(
      feeds[name],
      division ? await finalGames(db, division.id) : [],
    );
  }
  if (!division) return fail(404, "Unknown division or season");
  if (standings)
    return division.standings
      ? Response.json(JSON.parse(division.standings))
      : fail(503, "Standings have not synced");
  return calendar(await finalGames(db, division.id));
}
