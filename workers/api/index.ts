import { published, readConfig } from "../config.ts";
import { Hono } from "hono";
import { fail, readOnly } from "./http.ts";
import { scoresheet } from "./routes/games.ts";
import { seasons, divisionReport } from "./routes/seasons.ts";
import { stats } from "./routes/stats.ts";
import { roster } from "./routes/roster.ts";

// Legacy Workers use the hostname at / and local development uses a path.
const api = new Hono<{ Bindings: { DB: D1Database } }>({
  getPath(request) {
    const url = new URL(request.url);
    return url.pathname === "/"
      ? "/" + url.hostname.split(".")[0]
      : url.pathname.replace(/\/$/, "");
  },
});
api.use("*", readOnly);
api.onError((error) => {
  console.error("D1 read failed", error);
  return fail(503, "Database temporarily unavailable");
});
api.notFound(() => fail(404, "Unknown API"));
api.get("/season-config.js", async (c) => {
  const data = published(await readConfig(c.env.DB));
  return new Response("window.puhlConfig=" + JSON.stringify(data) + ";", {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
});
api.get("/seasons", (c) => seasons(c.env.DB));
api.get("/teams/:team/roster", (c) =>
  roster(c.env.DB, c.req.param("team"), c.req.query("subseason")),
);
api.get("/score-sheet/:id?", (c) =>
  scoresheet(c.env.DB, c.req.query("id") ?? c.req.param("id")),
);
api.get("/schedule-worker", (c) =>
  divisionReport(c.env.DB, new URL(c.req.url).searchParams, "schedule"),
);
api.get("/standings-worker", (c) =>
  divisionReport(c.env.DB, new URL(c.req.url).searchParams, "standings"),
);
api.get("/puhl-stats-players", (c) =>
  stats(c.env.DB, new URL(c.req.url).searchParams, "players"),
);
api.get("/puhl-stats-teams", (c) =>
  stats(c.env.DB, new URL(c.req.url).searchParams, "teams"),
);
export default api;
