import { editor } from "../workers/admin/seasons.ts";
import { Hono } from "hono";
import api from "../workers/api/index.ts";
import sync from "../workers/sync/index.ts";
const local = new Hono<{
  Bindings: { DB: D1Database };
  Variables: { email: string; localOrigin?: string };
}>();
local.use("*", async (c, next) => {
  c.set("localOrigin", "http://127.0.0.1:5174");
  c.set("email", "local@localhost");
  await next();
});
local.route("/api/seasons", editor);

async function divisions(db: D1Database) {
  const { results } = await db
    .prepare(
      `
    SELECT d.name FROM divisions d JOIN leagues l USING (league_id)
    WHERE l.code = ? ORDER BY d.division_id
  `,
    )
    .bind("PUHL")
    .all<{ name: string }>();
  return results.map((row) => row.name);
}

export default {
  async fetch(request: Request, env: { DB: D1Database }) {
    const url = new URL(request.url);
    if (url.hostname === "127.0.0.1" && url.pathname.startsWith("/api/seasons"))
      return local.fetch(request, env);
    if (url.pathname === "/health") {
      return Response.json({ divisions: await divisions(env.DB) });
    }
    return api.fetch(request, env);
  },

  scheduled: sync.scheduled,
};
