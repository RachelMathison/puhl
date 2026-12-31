import { fail } from "../http.ts";
import { latestScoresheet } from "../queries/games.ts";
export async function scoresheet(db: D1Database, id: string | undefined) {
  if (!id || !/^\d+$/.test(id)) return fail(400, "Provide a numeric game ID");
  const row = await latestScoresheet(db, id);
  return row
    ? new Response(row.payload, {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      })
    : fail(404, "No scoresheet published for this game");
}
