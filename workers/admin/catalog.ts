import type { AdminState } from "../season-types.ts";
import { readConfig } from "../config.ts";

export async function readAdmin(
  db: D1Database,
  slug?: string,
): Promise<AdminState> {
  const state = await readConfig(db, slug);
  const id = state.league.id;
  const [league, teams, calendars] = await db.batch<
    Record<string, string | number | null>
  >([
    db
      .prepare("SELECT logo_url,season_revision FROM leagues WHERE league_id=?")
      .bind(id),
    db
      .prepare(
        `SELECT t.team_key,t.short_name,
 (SELECT json_group_array(a.alias) FROM team_aliases a WHERE a.team_id=t.team_id) aliases
 FROM teams t WHERE t.league_id=?`,
      )
      .bind(id),
    db
      .prepare(
        "SELECT * FROM training_calendars WHERE league_id=? ORDER BY sort_order,name COLLATE NOCASE",
      )
      .bind(id),
  ]);
  if (league.results[0].season_revision !== state.revision)
    throw Error("League configuration changed during load");
  const details = new Map(teams.results.map((r) => [r.team_key, r]));
  return {
    ...state,
    league: {
      ...state.league,
      logoPath: String(league.results[0].logo_url ?? ""),
    },
    teams: state.teams.map((t) => {
      const r = details.get(t.id)!;
      return {
        ...t,
        shortName: String(r.short_name ?? ""),
        statsAliases: JSON.parse(String(r.aliases)) as string[],
      };
    }),
    calendars: calendars.results.map((r) => ({
      id: String(r.calendar_key),
      name: String(r.name),
      icsUrl: String(r.ics_url),
      siteUrl: String(r.site_url),
      enabled: !!r.enabled,
      sort_order: Number(r.sort_order),
    })),
  };
}

function logoPath(value: unknown) {
  const logo = text(value, "logo path", 300, true);
  if (
    logo &&
    (!/^\/?[a-zA-Z0-9_][a-zA-Z0-9_./ -]*$/.test(logo) || logo.includes(".."))
  )
    throw Error(
      "Enter a local logo path such as /assets/images/site/puhl_logo.png",
    );
  return logo;
}
function link(value: unknown, label: string) {
  const url = new URL(text(value, label, 2048));
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("Enter an HTTPS URL for " + label);
  return url.href;
}
const normalize = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

function text(value: unknown, label: string, max = 100, optional = false) {
  if (
    typeof value !== "string" ||
    (!optional && !value.trim()) ||
    value.trim().length > max ||
    /[\x00-\x1f<>"]/.test(value)
  )
    throw Error("Invalid " + label);
  return value.trim();
}

export function catalogStatements(
  db: D1Database,
  state: AdminState,
  kind: string,
  method: string,
  key: string | undefined,
  input: Record<string, unknown>,
) {
  if (kind === "league") {
    if (method !== "PUT" || key !== state.league.slug || input?.slug !== key)
      throw Error("Invalid league");
    return [
      db
        .prepare("UPDATE leagues SET name=?,logo_url=? WHERE league_id=?")
        .bind(
          text(input.name, "league name"),
          logoPath(input.logoPath) || null,
          state.league.id,
        ),
    ];
  }
  if (kind !== "teams" && kind !== "divisions" && kind !== "calendars")
    throw Error("Unknown catalog");
  const create = method === "POST";
  if (!input || create !== (key === undefined))
    throw Error("Invalid catalog request");
  const id = text(input.id, "key");
  const name = text(input.name, "name");
  const league = state.league.id;
  const exists = state[kind].some((row) => row.id === id);
  if (create) {
    if (!/^[a-z0-9][a-z0-9_-]{0,49}$/.test(id) || id in Object.prototype)
      throw Error(
        "Use lowercase letters, numbers, underscores or hyphens for the key.",
      );
    if (exists) throw Error("This key already exists.");
  } else if (key !== id || !exists)
    throw Error("Choose an existing entry. Keys cannot change.");

  if (kind === "divisions" || kind === "calendars") {
    const order = input.sort_order;
    if (typeof order !== "number" || !Number.isSafeInteger(order))
      throw Error("Enter a whole number for display order.");
    if (kind === "calendars") {
      if (typeof input.enabled !== "boolean")
        throw Error("Choose a calendar status.");
      return [
        db
          .prepare(
            create
              ? "INSERT INTO training_calendars(name,ics_url,site_url,enabled,sort_order,league_id,calendar_key) VALUES(?,?,?,?,?,?,?)"
              : "UPDATE training_calendars SET name=?,ics_url=?,site_url=?,enabled=?,sort_order=? WHERE league_id=? AND calendar_key=?",
          )
          .bind(
            name,
            link(input.icsUrl, "calendar feed"),
            link(input.siteUrl, "rink website"),
            Number(input.enabled),
            order,
            league,
            id,
          ),
      ];
    }
    if (
      state.divisions.some(
        (d) => d.id !== id && d.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw Error("Division name already exists.");
    return [
      db
        .prepare(
          create
            ? "INSERT INTO divisions(name,sort_order,league_id,division_key) VALUES(?,?,?,?)"
            : "UPDATE divisions SET name=?,sort_order=? WHERE league_id=? AND division_key=?",
        )
        .bind(name, order, league, id),
    ];
  }
  const division =
    input.defaultDivision ??
    state.teams.find((t) => t.id === id)?.defaultDivision ??
    "";
  if (division !== "" && !state.divisions.some((d) => d.id === division))
    throw Error("Choose a division in this league.");
  const database = text(input.database_name, "database name");
  const sports = text(input.sportsengine_name, "SportsEngine name");
  const abbreviation = text(input.abbreviation, "abbreviation", 20, true);
  const logo = logoPath(input.imagePath);
  const old = state.teams.find((t) => t.id === id);
  const shortName = text(
    input.shortName ?? old?.shortName ?? "",
    "short name",
    100,
    true,
  );
  const aliases = input.statsAliases ?? old?.statsAliases ?? [];
  if (!Array.isArray(aliases)) throw Error("Enter a list of stats aliases.");
  const unique = new Map<string, string>();
  for (const value of aliases) {
    const alias = text(value, "stats alias");
    const normalized = normalize(alias);
    if (!normalized || unique.has(normalized))
      throw Error("Enter distinct aliases with letters or numbers.");
    unique.set(normalized, alias);
  }
  for (const other of state.teams) {
    if (other.id === id) continue;
    const labels = [other.id, other.name, ...other.statsAliases];
    if (
      labels.some((label) => unique.has(normalize(label))) ||
      other.statsAliases.some((alias) =>
        [normalize(id), normalize(name)].includes(normalize(alias)),
      )
    )
      throw Error("Stats alias conflicts with " + other.name + ".");
  }
  if (typeof input.active !== "boolean") throw Error("Choose a team status.");
  const team = db
    .prepare(
      create
        ? "INSERT INTO teams(short_name,display_name,name,se_name,abbreviation,logo_url,active,default_division_id,league_id,team_key) VALUES(?,?,?,?,?,?,?,(SELECT division_id FROM divisions WHERE league_id=? AND division_key=?),?,?)"
        : "UPDATE teams SET short_name=?,display_name=?,name=?,se_name=?,abbreviation=?,logo_url=?,active=?,default_division_id=(SELECT division_id FROM divisions WHERE league_id=? AND division_key=?) WHERE league_id=? AND team_key=?",
    )
    .bind(
      shortName || null,
      name,
      database,
      sports,
      abbreviation,
      logo,
      Number(input.active),
      league,
      division,
      league,
      id,
    );
  return [
    team,
    db
      .prepare(
        "DELETE FROM team_aliases WHERE team_id=(SELECT team_id FROM teams WHERE league_id=? AND team_key=?)",
      )
      .bind(league, id),
    db
      .prepare(
        `INSERT INTO team_aliases(league_id,team_id,alias,normalized_alias) SELECT t.league_id,t.team_id,j.value,j.key FROM teams t CROSS JOIN json_each(?) j WHERE t.league_id=? AND t.team_key=?`,
      )
      .bind(JSON.stringify(Object.fromEntries(unique)), league, id),
  ];
}
