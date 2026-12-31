import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { parse } from "yaml";
import { getPlatformProxy } from "wrangler";
import api from "../workers/api/index.ts";
import { defensiveGames, defense } from "./defense.mts";

type Line = {
  careerId: number;
  sePlayerId: string;
  gp: number;
  g: number;
  a: number;
  sog: number;
  sv: number;
};
type Member = {
  team: string;
  name: string;
  position: string;
  career: number;
  division: string;
  registration: string;
};
type Team = { name: string; imagePath: string; id: string };
type Division = { name: string; teams: Team[] };
const sum = <T,>(rows: T[], field: (x: T) => number) =>
  rows.reduce((n, x) => n + field(x), 0);
const avg = <T,>(rows: T[], field: (x: T) => number) =>
  sum(rows, field) / rows.length;
const read = (file: string) => readFileSync(file, "utf8");
const config = parse(read("_data/season_config.yml"));
const league: Record<string, Division> = parse(
  read("_data/league_structure.yml"),
);
const current = config.seasons[config.active_season];
const games = Number(current.regular_season_games);
if (!Number.isInteger(games) || games <= 0)
  throw Error("Set regular_season_games for the active season");
// Explicit archive selection keeps current-season results out of preseason ratings.
const previous = config.seasons.fall_2026;
if (previous.subseason === current.subseason)
  throw Error("Select a prior season");
const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: "_dev/wrangler.jsonc",
  persist: { path: "_dev/.wrangler/state/v3" },
  remoteBindings: false,
});
const db = proxy.env.DB;
async function roster(sub: string) {
  return (
    await db
      .prepare(
        `SELECT ts.se_team_id team,rp.roster_name name,rp.position,
pi.career_id career,d.name division,rp.se_player_id registration
FROM team_roster rp JOIN player_identities pi USING(player_id)
JOIN team_seasons ts USING(team_season_id) JOIN division_seasons ds USING(division_season_id)
JOIN seasons s USING(season_id) JOIN divisions d USING(division_id) JOIN leagues l ON l.league_id=ds.league_id
WHERE l.code='PUHL' AND s.se_subseason_id=? ORDER BY rp.roster_name`,
      )
      .bind(sub)
      .all<Member>()
  ).results;
}
async function project() {
  const members = await roster(current.subseason);
  const history = await roster(previous.subseason);
  const response = await api.fetch(
    new Request(
      "http://localhost/puhl-stats-players/?subseason=" + previous.subseason,
    ),
    { DB: db },
  );
  const stats = (await response.json()) as {
    skaters: Line[];
    goalies: Line[];
    errors: unknown[];
  };
  if (!response.ok || stats.errors.length)
    throw Error("Incomplete historical reports");
  const scoring = (
    await db
      .prepare(
        `SELECT d.name,avg(gt.score) rate FROM games g
JOIN game_teams gt USING(game_id) JOIN division_seasons ds ON ds.division_season_id=g.division_season_id
JOIN divisions d USING(division_id) JOIN seasons s USING(season_id) JOIN leagues l ON l.league_id=ds.league_id
WHERE l.code='PUHL' AND s.se_subseason_id=? AND g.game_type='regular' AND g.status='FINAL' GROUP BY d.name`,
      )
      .bind(previous.subseason)
      .all<{ name: string; rate: number }>()
  ).results;
  const shotRows = await defensiveGames(db, previous.subseason);
  const divisions = Object.entries(league)
    .filter(([key]) => current.divisions[key])
    .map(([key, div]) => {
      const ids = current.divisions[key].team_ids;
      const model = defense(shotRows.filter((g) => g.division === div.name));
      const prior = new Set(
        history
          .filter((p) => p.division === div.name)
          .map((p) => p.registration),
      );
      const skaters = stats.skaters.filter(
        (p) =>
          prior.has(p.sePlayerId) && p.gp > 0 && p.g != null && p.a != null,
      );
      const goalies = stats.goalies.filter(
        (p) => prior.has(p.sePlayerId) && p.sog > 0 && p.sv != null && p.gp > 0,
      );
      const gp = sum(skaters, (p) => p.gp),
        shots = sum(goalies, (p) => p.sog);
      const rate = scoring.find((s) => s.name === div.name)?.rate;
      if (!gp || !shots || !rate)
        throw Error("Missing baseline for " + div.name);
      const baseG = sum(skaters, (p) => p.g) / gp,
        baseA = sum(skaters, (p) => p.a) / gp;
      const save = sum(goalies, (p) => p.sv) / shots,
        workload = shots / sum(goalies, (p) => p.gp);
      const teams = div.teams
        .filter((t) => ids[t.id])
        .map((t) => {
          const roster = members.filter((m) => m.team === ids[t.id]);
          if (!roster.length) throw Error("Missing roster for " + t.name);
          const players = roster.map((m) => {
            const goalie = m.position === "goalie";
            const lines = (goalie ? goalies : skaters).filter(
              (p) => p.careerId === m.career,
            );
            const gp = sum(lines, (p) => p.gp),
              g = sum(lines, (p) => p.g),
              a = sum(lines, (p) => p.a);
            const sa = sum(lines, (p) => p.sog),
              sv = sum(lines, (p) => p.sv);
            const adjusted = (sv + save * workload * 5) / (sa + workload * 5);
            return {
              name: m.name,
              defense: goalie ? null : model.player(m.career),
              goalie,
              gp,
              other:
                !gp &&
                history.some(
                  (p) =>
                    p.career === m.career &&
                    p.division !== div.name &&
                    p.position === m.position,
                ),
              goals: ((g + 5 * baseG) / (gp + 5)) * games,
              assists: ((a + 5 * baseA) / (gp + 5)) * games,
              g,
              a,
              sa,
              sv,
              adjusted,
              gsaa: (adjusted - save) * workload * games,
            };
          });
          const keepers = players.filter((p) => p.goalie);
          const forwardsAndDefense = players.filter((p) => !p.goalie);
          return {
            suppression: avg(
              forwardsAndDefense,
              (p) => p.defense?.estimate ?? 0,
            ),
            name: t.name,
            id: t.id,
            logo: t.imagePath,
            players,
            known: players.filter((p) => p.gp > 0).length,
            offense: sum(
              players.filter((p) => !p.goalie),
              (p) => p.goals,
            ),
            gsaa: keepers.length ? avg(keepers, (p) => p.gsaa) : 0,
          };
        });
      const mean = avg(teams, (t) => t.offense),
        meanSave = avg(teams, (t) => t.gsaa);
      const scale = (rate * games) / mean;
      const center = avg(teams, (t) => t.suppression);
      const adjustment = (t: (typeof teams)[number]) =>
        (t.suppression - center) *
        games *
        (1 - save - t.gsaa / (workload * games));
      const offset = avg(teams, adjustment);
      const ranks = teams
        .map((t) => {
          const gf = t.offense * scale,
            ga = rate * games - (t.gsaa - meanSave);
          const prevented = adjustment(t) - offset;
          return {
            ...t,
            gf,
            ga,
            diff: gf - ga,
            prevented,
            sa: model.baseline - (t.suppression - center),
          };
        })
        .sort((a, b) => b.diff - a.diff);
      return {
        name: div.name,
        key,
        save,
        workload,
        scale,
        teams: ranks,
        clubs: model.clubs,
        baseline: model.baseline,
      };
    });
  return { season: current.name, prior: previous.name, games, divisions };
}

const logos = new Set(
  Object.values(league).flatMap((d) => d.teams.map((t) => t.imagePath)),
);
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (
    !["127.0.0.1:4002", "localhost:4002"].includes(req.headers.host ?? "") ||
    req.method !== "GET"
  ) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url?.split("?")[0] ?? "";
  try {
    if (path === "/data") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(await project()));
    } else if (path === "/" || path === "/roster-strength/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(read("_dev/strength.html"));
    } else if (path === "/strength.js") {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.end(read("_dev/strength.js"));
    } else if (logos.has(path)) {
      res.setHeader("Content-Type", "image/png");
      res.end(readFileSync("." + path));
    } else res.writeHead(404).end();
  } catch (e) {
    console.error(e);
    res.writeHead(503).end("Check local roster and historical reports.");
  }
});
server.listen(4002, "127.0.0.1", () =>
  console.log("http://127.0.0.1:4002/roster-strength/"),
);
process.once("SIGINT", async () => {
  server.close();
  await proxy.dispose();
});
