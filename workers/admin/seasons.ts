import { catalogStatements, readAdmin } from "./catalog.ts";
import { Hono } from "hono";
import { type Season, type State } from "../config.ts";
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const numeric = (v: unknown) =>
  typeof v === "string" && /^[1-9]\d{0,17}$/.test(v);
function change(state: State, key: string, input: Season, activate: boolean) {
  check(
    /^[a-z][a-z0-9_-]{1,49}$/.test(key) && !(key in Object.prototype),
    "Invalid season key",
  );
  const old = state.seasons[key];
  const draft = !activate && (!old || !!old.draft);
  check(
    typeof input?.name === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9 .()_-]{0,79}$/.test(input.name.trim()),
    "Enter a season name",
  );
  const name = input.name.trim(),
    sub = input.subseason;
  check((draft && sub === "") || numeric(sub), "Enter a numeric subseason ID");
  check(
    !input.playoff_subseason || numeric(input.playoff_subseason),
    "Invalid playoff ID",
  );
  check(
    !input.playoff_subseason || input.playoff_subseason !== sub,
    "Playoff and regular IDs must differ",
  );
  if (old && !old.draft)
    check(
      old.name === name && old.subseason === sub,
      "Published identity cannot change",
    );
  for (const [other, s] of Object.entries(state.seasons)) {
    if (other === key) continue;
    check(
      s.name.toLowerCase() !== name.toLowerCase(),
      "Season name already exists",
    );
    for (const id of [sub, input.playoff_subseason])
      if (id)
        check(
          id !== s.subseason && id !== s.playoff_subseason,
          "Subseason ID already exists",
        );
  }
  const start = input.start_date || undefined,
    end = input.end_date || undefined;
  for (const value of [start, end])
    if (value) {
      const date = new Date(value + "T00:00:00Z");
      check(
        typeof value === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          Number.isFinite(date.getTime()) &&
          date.toISOString().slice(0, 10) === value,
        "Invalid season date",
      );
    }
  check(
    !start || !end || start <= end,
    "End date must be on or after the start date",
  );
  const games = input.regular_season_games;
  check(
    games === undefined ||
      (Number.isInteger(games) && games > 0 && games <= 999),
    "Invalid game count",
  );
  const next: Season = {
    ...old,
    start_date: start,
    end_date: end,
    name,
    subseason: sub,
    draft,
    regular_season_games: games,
    playoff_subseason: input.playoff_subseason || undefined,
    divisions: {},
  };
  const ids = new Set(),
    tags = new Set();
  const assigned = new Set<string>();
  const publishedIds =
    old && !old.draft
      ? new Map(
          Object.values(old.divisions).flatMap((d) =>
            Object.entries(d.team_ids),
          ),
        )
      : undefined;
  const known = new Set(state.teams.map((t) => t.id));
  check(
    input.divisions &&
      Object.keys(input.divisions).every((k) =>
        state.divisions.some((g) => g.id === k),
      ),
    "Unknown division",
  );
  for (const group of state.divisions) {
    const code = group.id;
    const d = input.divisions?.[code];
    if (!d) {
      check(
        !old || old.draft || !old.divisions[code],
        "Missing published division",
      );
      continue;
    }
    check(
      [
        ...Object.keys(d.team_ids ?? {}),
        ...Object.keys(d.team_tags ?? {}),
      ].every((k) => known.has(k)),
      "Unknown league team",
    );
    const standing = d?.standings_id;
    check(
      d &&
        ((draft && standing === "") ||
          (numeric(standing) && !tags.has(standing))),
      group.name + ": invalid or duplicate standings ID",
    );
    if (standing) tags.add(standing);
    const team_tags: Record<string, string> = {};
    const team_ids: Record<string, string> = {};
    for (const team of state.teams) {
      const id = d.team_ids?.[team.id];
      const tag = d.team_tags?.[team.id];
      if (!id && !tag) continue;
      check(
        team.active || old?.divisions[code]?.team_ids[team.id],
        team.name + ": reactivate this team before assigning it",
      );
      if (publishedIds) {
        check(
          publishedIds.get(team.id) === id,
          "Published team IDs cannot change",
        );
        const champion = Object.entries(old.champions ?? {}).find(
          ([, winner]) => winner.team === team.id,
        );
        check(
          !champion || champion[0] === code,
          team.name + ": a recorded champion must stay in its division",
        );
      }
      check(!assigned.has(team.id), team.name + ": choose only one division");
      assigned.add(team.id);
      check(
        (draft && !tag) || (numeric(tag) && !tags.has(tag)),
        team.name + ": invalid or duplicate calendar tag",
      );
      if (tag) {
        team_tags[team.id] = tag;
        tags.add(tag);
      }
      check(
        numeric(id) && !ids.has(id),
        team.name + ": invalid or duplicate team ID",
      );
      ids.add(id);
      team_ids[team.id] = id;
    }
    check(
      draft || old?.divisions[code] || Object.keys(team_ids).length,
      group.name + ": add at least one team",
    );

    next.divisions[code] = {
      standings_id: standing,
      team_tags,
      team_ids,
    };
  }
  check(
    !publishedIds || publishedIds.size === assigned.size,
    "Published teams cannot be removed",
  );
  check(draft || assigned.size, "Assign at least one team before activation");
  return next;
}
export const editor = new Hono<{
  Bindings: { DB: D1Database };
  Variables: { email: string; localOrigin?: string };
}>();
editor.get("/", async (c) =>
  c.json({
    ...(await readAdmin(c.env.DB, c.req.query("league"))),
    email: c.get("email"),
  }),
);
editor.use("*", async (c, next) => {
  if (
    c.req.header("Origin") !==
      (c.get("localOrigin") ?? new URL(c.req.url).origin) ||
    c.req.header("Content-Type") !== "application/json"
  )
    return c.json({ error: "Invalid request origin or format" }, 403);
  await next();
});
const conflict = "Configuration changed. Reload before saving.";
function revisionGuard(db: D1Database, state: State) {
  // A stale revision violates NOT NULL, aborting the whole D1 batch.
  return db
    .prepare(
      "UPDATE leagues SET season_revision=CASE WHEN season_revision=? THEN season_revision+1 END WHERE league_id=?",
    )
    .bind(state.revision, state.league.id);
}
editor.on(["POST", "PUT"], "/catalog/:kind/:key?", async (c) => {
  const body = await c.req.json().catch(() => null);
  const db = c.env.DB;
  const state = await readAdmin(db, c.req.query("league"));
  if (body?.revision !== state.revision)
    return c.json({ error: conflict }, 409);
  let statements;
  try {
    statements = catalogStatements(
      db,
      state,
      c.req.param("kind"),
      c.req.method,
      c.req.param("key"),
      body.entry,
    );
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  try {
    await db.batch([revisionGuard(db, state), ...statements]);
  } catch (e) {
    if (e instanceof Error && e.message.includes("leagues.season_revision"))
      return c.json({ error: conflict }, 409);
    throw e;
  }
  return c.json(await readAdmin(db, state.league.slug));
});
editor.put("/:key", async (c) => {
  const body = await c.req.json().catch(() => null);
  const state = await readAdmin(c.env.DB, c.req.query("league"));
  if (body?.revision !== state.revision)
    return c.json({ error: conflict }, 409);
  let next;
  try {
    next = change(
      state,
      c.req.param("key"),
      body.season,
      body.activate === true,
    );
  } catch (e) {
    return c.json(
      { error: e instanceof Error ? e.message : "Invalid season" },
      400,
    );
  }
  const key = c.req.param("key"),
    db = c.env.DB;
  const active = body.activate === true || key === state.active_season;
  const sql = (query: string, ...args: (string | number | null)[]) =>
    db.prepare(query).bind(...args);
  const leagueId = state.league.id;
  const batch = [revisionGuard(db, state)];
  if (active)
    batch.push(
      sql(
        "UPDATE seasons SET status='published' WHERE league_id=? AND status='active' AND season_key<>?",
        leagueId,
        key,
      ),
    );
  batch.push(
    sql(
      `INSERT INTO seasons(league_id,season_key,name,se_subseason_id,status,se_playoff_subseason_id,regular_season_games,start_date,end_date,updated_by,updated_at)
 SELECT league_id,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP FROM leagues WHERE league_id=?
 ON CONFLICT(league_id,season_key) DO UPDATE SET name=excluded.name,se_subseason_id=excluded.se_subseason_id,
 status=excluded.status,se_playoff_subseason_id=excluded.se_playoff_subseason_id,regular_season_games=excluded.regular_season_games,
 start_date=excluded.start_date,end_date=excluded.end_date,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,
      key,
      next.name,
      next.subseason || null,
      active
        ? "active"
        : next.draft
          ? "draft"
          : state.seasons[key]?.status === "archived"
            ? "archived"
            : "published",
      next.playoff_subseason ?? null,
      next.regular_season_games ?? null,
      next.start_date ?? null,
      next.end_date ?? null,
      c.get("email"),
      leagueId,
    ),
  );
  batch.push(
    sql(
      `INSERT INTO division_seasons(league_id,division_id,season_id)
 SELECT l.league_id,d.division_id,s.season_id FROM leagues l JOIN divisions d USING(league_id) JOIN seasons s USING(league_id)
 WHERE l.league_id=? AND s.season_key=? AND d.division_key IS NOT NULL AND d.division_key IN (SELECT value FROM json_each(?)) ON CONFLICT(division_id,season_id) DO NOTHING`,
      leagueId,
      key,
      JSON.stringify(Object.keys(next.divisions)),
    ),
  );
  const divisions = `SELECT ds.division_season_id FROM division_seasons ds JOIN seasons s USING(season_id) JOIN divisions d USING(division_id)
 JOIN leagues l ON l.league_id=ds.league_id WHERE l.league_id=? AND s.season_key=?`;
  const editable = !state.seasons[key] || state.seasons[key].draft;
  if (editable)
    batch.push(
      sql(
        `DELETE FROM team_seasons WHERE division_season_id IN (${divisions})`,
        leagueId,
        key,
      ),
    );
  else {
    // Clear tags in this transaction so two teams can swap them without a unique-key conflict.
    batch.push(
      sql(
        `UPDATE team_seasons SET se_calendar_tag=NULL WHERE division_season_id IN (${divisions})`,
        leagueId,
        key,
      ),
    );
  }
  if (editable)
    batch.push(
      sql(
        `DELETE FROM division_seasons WHERE division_season_id IN (${divisions} AND d.division_key NOT IN (SELECT value FROM json_each(?)))`,
        leagueId,
        key,
        JSON.stringify(Object.keys(next.divisions)),
      ),
    );
  for (const [code, d] of Object.entries(next.divisions)) {
    const id = `(${divisions} AND d.division_key=?)`;
    batch.push(
      sql(
        `UPDATE division_seasons SET se_standings_id=? WHERE division_season_id=${id}`,
        d.standings_id || null,
        leagueId,
        key,
        code,
      ),
    );
    for (const [team, external] of Object.entries(d.team_ids)) {
      const tag = d.team_tags[team] || null;
      if (editable)
        batch.push(
          sql(
            `INSERT INTO team_seasons(league_id,division_season_id,team_id,se_team_id,se_calendar_tag)
 SELECT t.league_id,${id},t.team_id,?,? FROM teams t JOIN leagues l USING(league_id) WHERE l.league_id=? AND t.team_key=?`,
            leagueId,
            key,
            code,
            external,
            tag,
            leagueId,
            team,
          ),
        );
      else
        batch.push(
          sql(
            `UPDATE team_seasons SET se_calendar_tag=?,division_season_id=${id} WHERE division_season_id IN (${divisions}) AND se_team_id=?`,
            tag,
            leagueId,
            key,
            code,
            leagueId,
            key,
            external,
          ),
        );
    }
  }
  try {
    await db.batch(batch);
  } catch (e) {
    if (e instanceof Error && e.message.includes("leagues.season_revision"))
      return c.json({ error: conflict }, 409);
    throw e;
  }
  return c.json(await readAdmin(db, state.league.slug));
});
