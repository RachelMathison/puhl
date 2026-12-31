import local from "./worker.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler";
import { syncCurrent } from "../workers/current-sync.ts";
import api from "../workers/api/index.ts";
import { syncReports, syncPlayoffPlayers } from "../workers/sync-reports.ts";
import players from "../workers/player-stats-worker.js";
import teams from "../workers/team-stats-worker.js";
import standings from "../workers/standings-worker.js";

const proxy = await getPlatformProxy({
  configPath: "_dev/wrangler.jsonc",
  persist: false,
  remoteBindings: false,
});
const db = proxy.env.DB;
const labels = new Map([
  ["10707408", "Bushtits"],
  ["10707409", "Spread Eagles"],
]);
async function load(path) {
  const id = path.match(/\/(\d+)\?/)?.[1];
  const label = labels.get(id);
  if (!label) throw new Error("Fixture unavailable");
  if (path.startsWith("/roster/"))
    return (
      "<title>" +
      label +
      " - Spring 2027</title>No players currently found on this roster"
    );
  const away = id === "10707408";
  return `<title>Spring 2027 - ${label}</title>teamPage-${id}
 <tr id="game_list_row_123" class="scheduled"><td>Sun Jan 3</td><td></td>
 <td>${away ? "@" : ""}<a class="teamName" href="/game/show/123?subseason=969992">${away ? "Spread Eagles" : "Bushtits"}</a></td>
 <td>Rink</td><td>10:00 UTC</td></tr>`;
}
try {
  const schema = [
    "0001_initial",
    "0002_remove_scheduled_placeholders",
    "0003_season_config",
    "0004_team_activity",
    "0005_default_division",
    "0006_season_division_changes",
    "0007_league_catalog",
  ]
    .map((name) => readFileSync("workers/migrations/" + name + ".sql", "utf8"))
    .join("\n");
  await db.batch(unstable_splitSqlQuery(schema).map((s) => db.prepare(s)));
  for (const updated of [0, 0]) {
    const result = await syncCurrent(db, load);
    assert.equal(result.games, 0, JSON.stringify(result));
    assert.equal(result.updated, updated);
    assert.equal(result.errors.length, 11);
    assert.equal(result.pending.length, 2);
  }
  assert.equal(
    await db.prepare("SELECT COUNT(*) FROM game_teams").first("COUNT(*)"),
    0,
  );
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM games").first("n"), 0);
  const rosterRequest = () =>
    api
      .fetch(
        new Request("https://localhost/teams/10707408/roster?subseason=969992"),
        { DB: db },
      )
      .then((response) => response.json());
  assert.deepEqual((await rosterRequest()).players, []);
  for (const number of ["", "17"]) {
    await syncCurrent(db, async (path) => {
      const html = await load(path);
      if (!path.startsWith("/roster/show/10707408?")) return html;
      return html.replace(
        "No players currently found on this roster",
        `<tr id="roster_player_456"><td class="number">${number}</td>
         <td class="name"><a href="/roster_players/456">Sam Lee</a></td>
         <td class="position">G</td></tr>`,
      );
    });
    const { players } = await rosterRequest();
    assert.equal(players.length, 1);
    assert.equal(players[0].number, number || null);
    assert.equal(players[0].position, "goalie");
    assert.equal(players[0].name, "Sam Lee");
  }
  const futureFinal = async (path) => {
    if (path === "/game/game_sheet/123")
      return '<span id="game_status">Final</span><span id="game_date">Jan 3, 2027</span><span id="game_time">7:00 PM PST</span>';
    return (await load(path)).replace('class="scheduled"', 'class="completed"');
  };
  const early = await syncCurrent(
    db,
    futureFinal,
    new Date("2026-12-01T00:00:00Z"),
  );
  assert.equal(early.games, 1);
  assert.equal(early.finals, 0);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM games").first("n"), 0);
  standings.fetch = async (request) => {
    const tag = new URL(request.url).searchParams.get("team");
    return Response.json(
      Array.from(
        { length: tag === "9697081" || tag === "123401" ? 5 : 4 },
        (_, i) => ({
          Team: String(i + 1),
          PTS: 0,
        }),
      ),
    );
  };
  players.fetch = async () =>
    Response.json({ skaters: [{ name: "Test" }], goalies: [] });
  teams.fetch = async () => Response.json({ teams: [] });
  assert.deepEqual(await syncReports(db, "969992"), {
    subseason: "969992",
    teams: 13,
    divisions: 3,
    errors: [],
  });
  assert.equal((await syncPlayoffPlayers(db, "969992", "123")).teams, 13);
  const origin = "http://127.0.0.1:5174";
  const path = origin + "/api/seasons";
  const config = await (
    await local.fetch(new Request(path), { DB: db })
  ).json();
  assert.equal(
    config.seasons.fall_2026.divisions.comp.team_tags.shags,
    "9565371",
  );
  assert.equal(
    config.seasons.fall_2026.divisions.comp.team_tags.bushtits,
    "9565373",
  );
  assert.equal(
    config.seasons.spring_2027.divisions.comp.calendar_tags,
    "9697081,9697082,9697083,9697084,9697085,9697096",
  );
  assert.equal(config.league.logoPath, "/assets/images/site/puhl_logo.png");
  assert.equal(config.teams.flatMap((t) => t.statsAliases).length, 13);
  assert.equal(
    config.teams.find((t) => t.id === "penguins").shortName,
    "Penguins",
  );
  assert.deepEqual(
    config.calendars.map((c) => c.id),
    ["wsc", "sherwood", "mv", "vmc"],
  );
  const season = structuredClone(config.seasons.spring_2027);
  season.name = "Fall 2027";
  season.subseason = "999111";
  let n = 123400;
  for (const d of Object.values(season.divisions)) {
    d.standings_id = String(++n);
    for (const key in d.team_ids) d.team_ids[key] = String(++n);
  }
  const save = (revision, activate, from = origin) =>
    local.fetch(
      new Request(path + "/fall_2027", {
        method: "PUT",
        headers: { Origin: from, "Content-Type": "application/json" },
        body: JSON.stringify({ revision, activate, season }),
      }),
      { DB: db },
    );
  const published = async () =>
    (await api.request("/season-config.js", {}, { DB: db })).text();
  assert.equal((await save(1, false, "https://example.com")).status, 403);
  season.start_date = "2027-09-01";
  season.end_date = "2027-08-01";
  assert.equal((await save(1, false)).status, 400);
  season.end_date = "2027-11-31";
  assert.equal((await save(1, false)).status, 400);
  season.end_date = "2027-12-31";
  const draft = await save(1, false);
  assert.equal(draft.status, 200);
  assert.equal(
    (await draft.json()).seasons.fall_2027.start_date,
    season.start_date,
  );
  assert.doesNotMatch(
    await (await api.request("/seasons", {}, { DB: db })).text(),
    /999111/,
  );
  assert.doesNotMatch(await published(), /fall_2027/);
  assert.equal((await save(1, true)).status, 409);
  season.subseason = "969992";
  assert.equal((await save(2, true)).status, 400);
  season.subseason = "999111";
  assert.equal((await save(2, true)).status, 200);
  assert.match(await published(), /"active_season":"fall_2027"/);
  assert.equal(
    await db
      .prepare("SELECT end_date FROM seasons WHERE status='active'")
      .first("end_date"),
    season.end_date,
  );
  assert.equal(
    await db.prepare("SELECT COUNT(*) n FROM team_seasons").first("n"),
    38,
  );
  const comp = season.divisions.comp.team_tags;
  [comp.bushtits, comp.eagles] = [comp.eagles, comp.bushtits];
  const swapped = await save(3, false);
  assert.equal(swapped.status, 200);
  assert.equal(
    (await swapped.json()).seasons.fall_2027.divisions.comp.team_tags.bushtits,
    "9697083",
  );
  const requests = [];
  await syncCurrent(db, async (path) => {
    requests.push(path);
    throw Error("offline");
  });
  assert.equal(requests.length, 13);
  assert.ok(requests.every((p) => p.endsWith("?subseason=999111")));
  assert.equal((await syncReports(db, "999111")).divisions, 3);
  // A completed game keeps its original division and participant through a transfer.
  const participant = await db
    .prepare(
      "SELECT team_season_id,division_season_id FROM team_seasons WHERE se_team_id=?",
    )
    .bind(season.divisions.comp.team_ids.bushtits)
    .first();
  const { team_season_id: ts, division_season_id: ds } = participant;
  await db
    .prepare(
      "INSERT INTO games(se_game_id,division_season_id,start_time,status) VALUES('transfer',?,'2027-09-12','FINAL')",
    )
    .bind(ds)
    .run();
  const insertParticipant = db.prepare(
    "INSERT INTO game_teams(game_id,division_season_id,team_season_id,side,score) SELECT game_id,?,?, 'home',? FROM games WHERE se_game_id='transfer' ON CONFLICT(game_id,side) DO UPDATE SET score=excluded.score",
  );
  await insertParticipant.bind(ds, ts, 1).run();
  const target = Object.keys(season.divisions).find((code) => code !== "comp");
  const original = season.divisions.comp.team_ids.bushtits;
  for (const field of ["team_ids", "team_tags"]) {
    season.divisions[target][field].bushtits =
      season.divisions.comp[field].bushtits;
    delete season.divisions.comp[field].bushtits;
  }
  season.divisions[target].team_ids.bushtits = "5555555";
  assert.equal((await save(4, false)).status, 400);
  season.divisions[target].team_ids.bushtits = original;
  const changeDivision = await save(4, false);
  assert.equal(changeDivision.status, 200);
  const changed = await changeDivision.json();
  assert.equal(
    changed.seasons.fall_2027.divisions[target].team_ids.bushtits,
    original,
  );
  assert.equal(
    changed.seasons.spring_2027.divisions.comp.team_ids.bushtits,
    "10707408",
  );
  assert.equal(
    changed.teams.find((t) => t.id === "bushtits").defaultDivision,
    "comp",
  );

  await insertParticipant.bind(ds, ts, 2).run();
  assert.equal(
    await db
      .prepare(
        "SELECT score FROM game_teams WHERE division_season_id=? AND team_season_id=?",
      )
      .bind(ds, ts)
      .first("score"),
    2,
  );
  assert.deepEqual(
    (await db.prepare("PRAGMA foreign_key_check").all()).results,
    [],
  );
  await db.batch(
    [
      "INSERT INTO leagues(code,slug,name) VALUES('TWO','second','Second League')",
      "INSERT INTO divisions(league_id,name,division_key) VALUES(2,'Gold','gold'),(2,'Silver','silver')",
      "INSERT INTO teams(league_id,team_key,name,display_name,se_name) VALUES(2,'new','New','New Team','New'),(2,'spare','Spare','Spare','Spare')",
    ].map((q) => db.prepare(q)),
  );
  const second = await (
    await local.fetch(new Request(path + "?league=second"), { DB: db })
  ).json();
  assert.deepEqual(
    second.teams.map((t) => t.name),
    ["New Team", "Spare"],
  );
  assert.deepEqual(
    second.divisions.map((d) => d.id),
    ["gold", "silver"],
  );
  assert.deepEqual(second.seasons, {});
  const entry = {
    standings_id: "77",
    team_ids: { new: "88" },
    team_tags: { new: "99" },
  };
  const put = (revision, divisions, activate = false) =>
    local.fetch(
      new Request(path + "/fall_2027?league=second", {
        method: "PUT",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          revision,
          activate,
          season: { name: "Fall 2027", subseason: "333", divisions },
        }),
      }),
      { DB: db },
    );
  assert.equal(
    (await put(1, { gold: { ...entry, team_ids: { bushtits: "11" } } })).status,
    400,
  );
  assert.equal((await put(1, { gold: entry })).status, 200);
  const moved = await put(2, { silver: entry }, true);
  assert.equal(moved.status, 200);
  const result = (await moved.json()).seasons.fall_2027;
  assert.deepEqual(Object.keys(result.divisions), ["silver"]);
  assert.deepEqual(result.divisions.silver.team_ids, { new: "88" });
  assert.equal(
    await db
      .prepare("SELECT count(*) n FROM seasons WHERE status='active'")
      .first("n"),
    2,
  );
  assert.doesNotMatch(await published(), /New Team|silver/);
  const catalog = (revision, kind, entry, key, from = origin) =>
    local.fetch(
      new Request(
        path +
          "/catalog/" +
          kind +
          (key ? "/" + encodeURIComponent(key) : "") +
          "?league=second",
        {
          method: key ? "PUT" : "POST",
          headers: { Origin: from, "Content-Type": "application/json" },
          body: JSON.stringify({ revision, entry }),
        },
      ),
      { DB: db },
    );
  assert.equal(
    config.teams.find((t) => t.id === "bushtits").defaultDivision,
    "comp",
  );
  const team = {
    ...second.teams[0],
    active: false,
    name: "Renamed",
    defaultDivision: "gold",
  };
  assert.equal(
    (await catalog(3, "teams", { ...team, defaultDivision: "comp" }, "new"))
      .status,
    400,
  );
  assert.equal(
    (await catalog(3, "teams", team, "new", "https://example.org")).status,
    403,
  );
  assert.equal(
    (await catalog(3, "teams", { ...team, id: "changed" }, "new")).status,
    400,
  );
  assert.equal(
    (
      await catalog(
        3,
        "teams",
        { ...team, imagePath: "https://example.org/logo.png" },
        "new",
      )
    ).status,
    400,
  );
  const inactive = await catalog(3, "teams", team, "new");
  assert.equal(inactive.status, 200);
  const updated = await inactive.json();
  assert.equal(updated.teams.find((t) => t.id === "new").active, false);
  assert.equal(
    updated.teams.find((t) => t.id === "new").defaultDivision,
    "gold",
  );
  assert.deepEqual(updated.seasons.fall_2027.divisions.silver.team_ids, {
    new: "88",
  });
  assert.equal((await put(4, { silver: entry }, true)).status, 200);
  assert.equal((await catalog(4, "teams", team, "new")).status, 409);
  const division = { id: "bronze", name: "Bronze", sort_order: 4 };
  assert.equal((await catalog(5, "divisions", division)).status, 200);
  assert.equal((await catalog(6, "divisions", division)).status, 400);
  const renamed = await catalog(
    6,
    "divisions",
    { ...division, name: "Open", sort_order: -1 },
    "bronze",
  );
  assert.equal((await renamed.json()).divisions[0].name, "Open");
  const added = {
    ...team,
    id: "blue_birds",
    name: "Blue Birds",
    database_name: "Blue",
    sportsengine_name: "Blue",
    imagePath: "/assets/images/blue.png",
  };
  assert.equal((await catalog(7, "teams", added)).status, 200);
  const assign = () =>
    put(8, {
      silver: {
        ...entry,
        team_ids: { new: "88", blue_birds: "89" },
        team_tags: { new: "99", blue_birds: "100" },
      },
    });
  assert.match((await (await assign()).json()).error, /reactivate/);
  assert.equal(
    (await catalog(8, "teams", { ...added, active: true }, added.id)).status,
    200,
  );
  assert.equal(
    (await catalog(9, "teams", { ...division, id: "constructor" })).status,
    400,
  );
  assert.deepEqual(second.calendars, []);
  const renamedTeam = {
    ...added,
    active: true,
    shortName: "Birds",
    statsAliases: ["B.B.", "Bush"],
  };
  const withAliases = await catalog(9, "teams", renamedTeam, added.id);
  assert.equal(withAliases.status, 200);
  const details = (await withAliases.json()).teams.find(
    (t) => t.id === added.id,
  );
  assert.deepEqual(details.statsAliases.sort(), ["B.B.", "Bush"]);
  assert.equal(details.shortName, "Birds");
  assert.equal(
    (await catalog(10, "teams", { ...team, statsAliases: ["b b"] }, "new"))
      .status,
    400,
  );
  assert.equal(
    (
      await catalog(
        10,
        "teams",
        { ...team, statsAliases: ["Blue birds"] },
        "new",
      )
    ).status,
    400,
  );
  const removed = await catalog(
    10,
    "teams",
    { ...renamedTeam, statsAliases: [] },
    added.id,
  );
  assert.deepEqual(
    (await removed.json()).teams.find((t) => t.id === added.id).statsAliases,
    [],
  );
  const rink = { ...config.calendars[0], id: "local" };
  assert.equal(
    (await catalog(11, "calendars", { ...rink, icsUrl: "javascript:bad" }))
      .status,
    400,
  );
  assert.equal((await catalog(11, "calendars", rink)).status, 200);
  const disabled = await catalog(
    12,
    "calendars",
    { ...rink, enabled: false },
    rink.id,
  );
  assert.equal((await disabled.json()).calendars[0].enabled, false);
  const settings = {
    slug: "second",
    name: "Second League",
    logoPath: "/assets/images/site/second.png",
  };
  assert.equal((await catalog(13, "league", settings, "puhl")).status, 400);
  const edited = await catalog(13, "league", settings, "second");
  assert.equal((await edited.json()).league.logoPath, settings.logoPath);
  const first = await (await local.fetch(new Request(path), { DB: db })).json();
  assert.deepEqual(first.calendars, config.calendars);
  assert.equal(first.league.logoPath, config.league.logoPath);
  console.log(
    "Aliases, short names, training calendars and league settings passed",
  );
  console.log("Team activity, catalog changes and permanent keys passed");
  console.log("D1 league isolation, division changes and sitting out passed");
  console.log("Draft, conflict, activation and new season sync checks passed");
  console.log("Offline schedule, retry and report sync checks passed");
} finally {
  await proxy.dispose();
}
