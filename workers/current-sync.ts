import { textContent as text, parseScoreSheet } from "./score-sheet-worker.js";
import { rosterRoles } from "./roster-roles.ts";

type Team = { id: string; label: string; ds: number; ts: number };
type StoredGame = {
  game_id: number;
  se_game_id: string;
  division_season_id: number;
  status: string;
  start_time: string;
  location: string | null;
  finalized_at: string | null;
  last_synced_at: string;
};

type RosterRow = {
  se_player_id: string;
  roster_name: string;
  jersey_number: string | null;
  roster_id: number;
};
type SyncReport = {
  busy?: false;
  games: number;
  updated: number;
  registrations: number;
  finals: number;
  queued?: number;
  pending: string[];
  errors: string[];
};
type Player = { name: string; number: string | null; sePlayerId?: string };
type SheetTeam = ReturnType<typeof parseScoreSheet>["teams"][number];
type ScoringTeam = Omit<
  SheetTeam,
  "skaters" | "goalies" | "periods" | "shotsOnGoalByPeriod"
> & {
  skaters: (SheetTeam["skaters"][number] & Player)[];
  goalies: (SheetTeam["goalies"][number] & Player)[];
  periods: Record<string, number | null>;
  shotsOnGoalByPeriod: Record<string, number | null>;
};
const origin = "https://wicadulthockey.sportngin.com";
import { runtime } from "./config.ts";

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

async function read(path: string) {
  const res = await fetch(origin + path, {
    signal: AbortSignal.timeout(20000),
  });
  check(res.ok, path + " HTTP " + res.status);
  return res.text();
}

export function parseRoster(html: string) {
  const players = [];
  for (const [, id, row] of html.matchAll(
    /<tr\b[^>]*id="roster_player_(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi,
  )) {
    const field = (key: string) =>
      text(
        row.match(
          new RegExp('<td class="' + key + '"[^>]*>([\\s\\S]*?)</td>', "i"),
        )?.[1],
      );
    const name = field("name");
    check(
      name && row.includes("/roster_players/" + id),
      "Invalid roster row " + id,
    );
    players.push({
      id,
      name,
      number: field("number") || null,
      ...rosterRoles(name, field("position")),
    });
  }
  check(
    players.length || /No players currently found on this roster/i.test(html),
    "Unexpected roster format",
  );
  return players;
}

export async function syncCurrent(
  db: D1Database,
  load = read,
  now = new Date(),
): Promise<SyncReport | { busy: true }> {
  const { activeSeason } = await runtime(db);
  const sub = activeSeason.subseason;
  const key = "PUHL:" + sub;
  const [, run] = await db.batch<{ run_id: number }>([
    db
      .prepare(
        "UPDATE sync_runs SET status='abandoned', finished_at=CURRENT_TIMESTAMP WHERE season_key=? AND status='running' AND started_at<datetime('now','-30 minutes')",
      )
      .bind(key),
    db
      .prepare(
        "INSERT INTO sync_runs(season_key,status) VALUES(?,'running') ON CONFLICT DO NOTHING RETURNING run_id",
      )
      .bind(key),
  ]);
  if (!run.results.length) return { busy: true };
  const report: SyncReport = {
    games: 0,
    updated: 0,
    registrations: 0,
    finals: 0,
    pending: [],
    errors: [],
  };
  try {
    await createUpdate(activeSeason)(
      db,
      report,
      load,
      now,
      run.results[0].run_id,
    );
  } catch (e) {
    report.errors.push(e instanceof Error ? e.message : String(e));
  }
  await db
    .prepare(
      "UPDATE sync_runs SET finished_at=CURRENT_TIMESTAMP,status=?,report=? WHERE run_id=?",
    )
    .bind(
      report.errors.length ? "incomplete" : "ok",
      JSON.stringify(report),
      run.results[0].run_id,
    )
    .run();
  return report;
}
function createUpdate(
  activeSeason: Awaited<ReturnType<typeof runtime>>["activeSeason"],
) {
  const { subseason: sub, name: season, teams } = activeSeason;
  type PendingGame = {
    id: string;
    rows: ScheduleRow[];
    old: StoredGame | undefined;
  };
  type ScheduleRow = ReturnType<typeof parseSchedule>["games"][number];
  function parseSchedule(html: string, team: Team) {
    const title = text(html.match(/<title>(.*?)<\/title>/i)?.[1]);
    check(
      title.includes(season) && title.endsWith(" - " + team.label),
      "Wrong schedule " + title,
    );
    const page = html.match(/teamPage-(\d+)/)?.[1];
    check(page, "Missing team page");
    const games = [];
    for (const [, id, classes, row] of html.matchAll(
      /<tr id="game_list_row_(\d+)" class="([^"]+)">([\s\S]*?)<\/tr>/g,
    )) {
      const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(
        (m) => text(m[1]),
      );
      const opponent = text(row.match(/class="teamName"[^>]*>(.*?)<\/a>/)?.[1]);
      check(
        cells.length >= 5 &&
          opponent &&
          row.includes("/game/show/" + id + "?subseason=" + sub),
        "Invalid game " + id,
      );
      games.push({
        id,
        team,
        opponent,
        side: cells[2].startsWith("@") ? "away" : "home",

        complete: classes.includes("completed"),
      });
    }
    check(games.length, "No schedule rows");
    return { games, page };
  }

  async function setup(db: D1Database) {
    const rows = await db
      .prepare(
        `SELECT ts.se_team_id id,ts.team_season_id ts,ds.division_season_id ds
 FROM team_seasons ts JOIN division_seasons ds USING(division_season_id)
 JOIN seasons s USING(season_id) JOIN leagues l ON l.league_id=s.league_id
 WHERE l.code='PUHL' AND s.se_subseason_id=? AND s.status='active'`,
      )
      .bind(sub)
      .all<{ id: string; ts: number; ds: number }>();
    return teams.map((t) => {
      const row = rows.results.find((r) => r.id === t.id);
      check(row, "Missing registration for " + t.name);
      return { ...row, label: t.sheetName };
    });
  }

  // Only publish games confirmed by both teams. Missing rows never delete history.
  async function update(
    db: D1Database,
    report: SyncReport,
    load: typeof read,
    now: Date,
    runId: number,
  ) {
    const sql = (q: string, ...args: unknown[]) => db.prepare(q).bind(...args);
    const list = await setup(db);
    const games = new Map<string, ScheduleRow[]>();
    for (const team of list) {
      try {
        const schedule = parseSchedule(
          await load(
            "/schedule/team_instance/" + team.id + "?subseason=" + sub,
          ),
          team,
        );
        for (const row of schedule.games) {
          if (!row.complete) continue;
          const rows = games.get(row.id) ?? [];
          rows.push(row);
          games.set(row.id, rows);
        }
        const html = await load(
          "/roster/show/" + schedule.page + "?subseason=" + sub,
        );
        const title = text(html.match(/<title>(.*?)<\/title>/i)?.[1]);
        check(
          title.includes(season) && title.startsWith(team.label + " -"),
          "Wrong roster " + title,
        );
        const players = parseRoster(html);
        if (!players.length) report.pending.push(team.label);
        else
          await db.batch(
            players.map((p) =>
              sql(
                `INSERT INTO team_roster
        (team_season_id,se_player_id,roster_name,jersey_number,profile_url,position,captain_role) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(team_season_id,se_player_id) DO UPDATE SET
        roster_name=excluded.roster_name,jersey_number=excluded.jersey_number,profile_url=excluded.profile_url,
        position=excluded.position,captain_role=excluded.captain_role
        WHERE roster_name IS NOT excluded.roster_name OR jersey_number IS NOT excluded.jersey_number
          OR profile_url IS NOT excluded.profile_url OR position IS NOT excluded.position
          OR captain_role IS NOT excluded.captain_role`,
                team.ts,
                p.id,
                p.name,
                p.number,
                origin + "/roster_players/" + p.id,
                p.position,
                p.captainRole,
              ),
            ),
          );
        report.registrations += players.length;
      } catch (e) {
        report.errors.push(
          team.label + ": " + (e instanceof Error ? e.message : String(e)),
        );
      }
    }
    const current = await sql(
      `SELECT g.* FROM games g JOIN division_seasons USING(division_season_id)
    JOIN seasons USING(season_id) JOIN leagues ON leagues.league_id=seasons.league_id
    WHERE leagues.code='PUHL' AND se_subseason_id=?`,
      sub,
    ).all<StoredGame>();
    const known = new Map(current.results.map((g) => [g.se_game_id, g]));
    const due: PendingGame[] = [];
    for (const [id, rows] of games) {
      try {
        const [a, b] = rows;
        const old = known.get(id);
        check(
          rows.length === 2 &&
            (old?.status === "FINAL" || a.team.ds === b.team.ds) &&
            a.side !== b.side &&
            a.team.label === b.opponent &&
            b.team.label === a.opponent &&
            a.complete === b.complete,
          "Schedule conflict",
        );
        check(
          !old ||
            old.status === "FINAL" ||
            old.division_season_id === a.team.ds,
          "Changed division",
        );
        if (old?.status === "FINAL") {
          if (!old.finalized_at) continue;
          const age = now.getTime() - Date.parse(old.finalized_at);
          const checked =
            Date.parse(old.last_synced_at) - Date.parse(old.finalized_at);
          if (
            [1, 7].some(
              (days) => age >= days * 86400000 && checked < days * 86400000,
            )
          )
            due.push({ id, rows, old });
        } else due.push({ id, rows, old });
        report.games++;
      } catch (e) {
        report.errors.push(
          id + ": " + (e instanceof Error ? e.message : String(e)),
        );
      }
    }
    // Reserve request capacity for the 26 schedule/roster reads and retry failures next run.
    // Rotate through backlogs so ten unresolved games cannot block newer finals.
    if (due.length > 10) due.push(...due.splice(0, (runId * 10) % due.length));
    report.queued = Math.max(0, due.length - 10);
    for (const game of due.slice(0, 10)) {
      try {
        await saveFinal(db, game, load, now.toISOString());
        report.finals++;
        report.updated++;
      } catch (e) {
        report.errors.push(
          game.id + ": " + (e instanceof Error ? e.message : String(e)),
        );
      }
    }
  }

  async function saveFinal(
    db: D1Database,
    { id, rows, old }: PendingGame,
    load: typeof read,
    stamp: string,
  ) {
    const sql = (q: string, ...args: unknown[]) => db.prepare(q).bind(...args);
    const path = "/game/game_sheet/" + id;
    const sheet = parseScoreSheet(await load(path), id, origin + path);
    check(
      sheet.status &&
        /^final(\/(ot|so))?$/i.test(sheet.status) &&
        sheet.teams.length === 2,
      "Final sheet not ready",
    );
    const start = new Date(sheet.date + " " + sheet.time).toISOString();
    check(start < stamp, "Game has not started");
    const box = await load("/game/show/" + id + "?subseason=" + sub);
    const ids = new Set(
      [...box.matchAll(/roster_players\/(\d+)/g)].map((m) => m[1]),
    );
    const stats = [];
    const used = new Set<string>();
    for (const t of sheet.teams as ScoringTeam[]) {
      const team = rows.find(
        (r) => r.team.label === t.name && r.side === t.side,
      )?.team;
      check(team && Number.isInteger(t.score), "Invalid team or score");
      const roster = (
        await sql(
          "SELECT * FROM team_roster WHERE team_season_id=?",
          team.ts,
        ).all<RosterRow>()
      ).results;
      for (const p of [...t.skaters, ...t.goalies]) {
        const matches = roster.filter(
          (r) =>
            ids.has(r.se_player_id) &&
            r.roster_name === p.name &&
            r.jersey_number === p.number,
        );
        check(
          matches.length === 1,
          "Unresolved registration for " + team.label,
        );
        p.sePlayerId = matches[0].se_player_id;
        used.add(p.sePlayerId);
      }
      stats.push({ t, team, roster });
    }
    check(
      ids.size === used.size &&
        (ids.size ||
          box.includes("game_center") ||
          box.includes("POWER PLAYS")),
      "Incomplete box score",
    );
    const payload = JSON.stringify(sheet);
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(payload),
    );
    const hash = Array.from(new Uint8Array(bytes), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    if (old?.status === "FINAL") {
      const prev = await sql(
        "SELECT content_hash,payload FROM game_snapshots WHERE game_id=? ORDER BY snapshot_id DESC LIMIT 1",
        old.game_id,
      ).first<{ content_hash: string; payload: string }>();
      if (prev?.content_hash === hash) {
        await sql(
          "UPDATE games SET last_synced_at=? WHERE game_id=?",
          stamp,
          old.game_id,
        ).run();
        return;
      }
      if (prev)
        for (const t of (JSON.parse(prev.payload) as { teams: ScoringTeam[] })
          .teams) {
          const next = sheet.teams.find((x) => x.name === t.name);
          check(
            next &&
              (!t.skaters.length || next.skaters.length) &&
              (!t.goalies.length || next.goalies.length),
            "Incomplete correction",
          );
        }
    }
    const ds = old?.division_season_id ?? rows[0].team.ds;
    const batch = [
      sql(
        `INSERT INTO games(se_game_id,division_season_id,start_time,location,game_type,status,result_type,last_synced_at,finalized_at)
    VALUES(?,?,?,?,'regular','FINAL',?,?,?) ON CONFLICT(se_game_id) DO UPDATE SET status='FINAL',
    start_time=excluded.start_time,location=excluded.location,result_type=excluded.result_type,
    last_synced_at=excluded.last_synced_at,finalized_at=coalesce(games.finalized_at,excluded.finalized_at)
    WHERE games.division_season_id=excluded.division_season_id`,
        id,
        ds,
        start,
        sheet.location,
        sheet.status.split("/")[1]?.toUpperCase() ?? "REG",
        stamp,
        stamp,
      ),
    ];
    const gameId =
      "(SELECT game_id FROM games WHERE se_game_id=? AND division_season_id=?)";
    batch.push(
      sql(
        `INSERT INTO game_snapshots(game_id,source_url,payload,content_hash,fetched_at,parser_version)
    VALUES(${gameId},?,?,?,?,1)`,
        id,
        ds,
        sheet.sourceUrl,
        payload,
        hash,
        stamp,
      ),
    );
    for (const { t, team, roster } of stats) {
      batch.push(
        sql(
          `INSERT INTO game_teams(game_id,division_season_id,team_season_id,side,score,shots,pp_goals,pp_opportunities,pim)
      VALUES(${gameId},?,?,?,?,?,?,?,?) ON CONFLICT(game_id,side) DO UPDATE SET
      score=excluded.score,shots=excluded.shots,pp_goals=excluded.pp_goals,pp_opportunities=excluded.pp_opportunities,
      pim=excluded.pim WHERE team_season_id=excluded.team_season_id`,
          id,
          ds,
          ds,
          team.ts,
          t.side,
          t.score,
          t.shotsOnGoal,
          t.powerPlay?.goals ?? null,
          t.powerPlay?.opportunities ?? null,
          t.penaltyMinutes,
        ),
      );
      const gt = `(SELECT game_team_id FROM game_teams WHERE game_id=${gameId} AND team_season_id=?)`;
      for (const table of ["game_periods", "game_skaters", "game_goalies"])
        batch.push(
          sql(`DELETE FROM ${table} WHERE game_team_id=${gt}`, id, ds, team.ts),
        );
      const insert = (table: string, ...values: unknown[]) =>
        batch.push(
          sql(
            `INSERT INTO ${table} VALUES(${gt},${values.map(() => "?").join(",")})`,
            id,
            ds,
            team.ts,
            ...values,
          ),
        );
      for (const key of new Set([
        ...Object.keys(t.periods),
        ...Object.keys(t.shotsOnGoalByPeriod),
      ])) {
        insert(
          "game_periods",
          key === "SO" ? "SO" : key.startsWith("OT") ? "OT" : "REG",
          Number(key.replace(/^(OT|SO)/, "")) || 1,
          t.periods[key] ?? null,
          t.shotsOnGoalByPeriod[key] ?? null,
        );
      }
      const rid = (p: Player) => {
        const row = roster.find((r) => r.se_player_id === p.sePlayerId);
        check(row, "Missing roster entry for " + p.name);
        return row.roster_id;
      };
      for (const p of t.skaters)
        insert(
          "game_skaters",
          team.ts,
          rid(p),
          p.number,
          p.goals,
          p.assists,
          p.ppg,
          p.ppa,
          p.pim,
          p.gwg,
        );
      for (const p of t.goalies) {
        const [m, s] = p.minutes?.split(":").map(Number) ?? [];
        insert(
          "game_goalies",
          team.ts,
          rid(p),
          p.number,
          Number.isFinite(m * 60 + s) ? m * 60 + s : null,
          p.shots,
          p.saves,
          p.decision,
        );
      }
    }
    await db.batch(batch);
  }

  return update;
}
export default {
  async scheduled(event: ScheduledController, env: { DB: D1Database }) {
    const report = await syncCurrent(env.DB);
    console.log(report);
    if (!report.busy && report.errors.length)
      throw new Error(report.errors.join("; "));
  },
};
