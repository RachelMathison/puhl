import type { State, Config, Season } from "./season-types.ts";
export type { State, Season } from "./season-types.ts";

export async function readConfig(
  db: D1Database,
  slug = "puhl",
): Promise<State> {
  const base = `FROM seasons s JOIN leagues l USING(league_id) LEFT JOIN division_seasons ds USING(season_id)
 LEFT JOIN divisions d USING(division_id)`;
  const filter = "WHERE l.slug=? AND s.season_key IS NOT NULL";
  const [settings, teams, leagues, divisions, catalog] = await db.batch<
    Record<string, string | number | null>
  >([
    db
      .prepare(
        `SELECT l.season_revision,s.*,d.division_key,ds.se_standings_id,w.team_key champion_team_key,g.se_game_id championship_game_id ${base}
 LEFT JOIN team_seasons winner ON winner.team_season_id=ds.champion_team_season_id LEFT JOIN teams w ON w.team_id=winner.team_id
 LEFT JOIN games g ON g.game_id=ds.championship_game_id ${filter} ORDER BY s.season_id DESC,d.sort_order`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT s.season_key,d.division_key,t.team_key,ts.se_team_id,ts.se_calendar_tag ${base} JOIN team_seasons ts USING(division_season_id)
 JOIN teams t USING(team_id) ${filter} ORDER BY ts.se_calendar_tag`,
      )
      .bind(slug),
    db.prepare(
      "SELECT league_id,code,slug,name,season_revision FROM leagues ORDER BY name",
    ),
    db
      .prepare(
        "SELECT division_key,d.name,d.sort_order FROM divisions d JOIN leagues l USING(league_id) WHERE l.slug=? ORDER BY sort_order,division_id",
      )
      .bind(slug),
    db
      .prepare(
        "SELECT team_key,t.name,display_name,se_name,abbreviation,t.logo_url,t.active,d.division_key FROM teams t JOIN leagues l USING(league_id) LEFT JOIN divisions d ON d.division_id=t.default_division_id AND d.league_id=t.league_id WHERE l.slug=? ORDER BY display_name COLLATE NOCASE",
      )
      .bind(slug),
  ]);
  const seasons: Record<string, Season> = {};
  let active_season = "";
  for (const row of settings.results) {
    const key = String(row.season_key),
      code = String(row.division_key);
    if (row.status === "active") active_season = key;
    const s: Season = (seasons[key] ??= {
      name: String(row.name),
      subseason: String(row.se_subseason_id ?? ""),
      status: row.status as Season["status"],
      draft: row.status === "draft",
      divisions: {},
    });
    if (row.start_date) s.start_date = String(row.start_date);
    if (row.end_date) s.end_date = String(row.end_date);
    if (row.regular_season_games)
      s.regular_season_games = Number(row.regular_season_games);
    if (row.se_playoff_subseason_id)
      s.playoff_subseason = String(row.se_playoff_subseason_id);
    if (row.division_key == null) continue;
    if (row.champion_team_key && row.championship_game_id)
      (s.champions ??= {})[code] = {
        team: String(row.champion_team_key),
        game: String(row.championship_game_id),
      };
    const standings_id = String(row.se_standings_id ?? "");
    s.divisions[code] = {
      standings_id,
      calendar_tags: standings_id,
      team_ids: {},
      team_tags: {},
    };
  }
  for (const r of teams.results) {
    const d = seasons[String(r.season_key)].divisions[String(r.division_key)];
    const team = String(r.team_key);
    d.team_ids[team] = String(r.se_team_id);
    if (r.se_calendar_tag) {
      d.team_tags[team] = String(r.se_calendar_tag);
      d.calendar_tags += "," + r.se_calendar_tag;
    }
  }
  const options = leagues.results.map((r) => ({
    id: Number(r.league_id),
    name: String(r.name),
    code: String(r.code),
    slug: String(r.slug),
  }));
  const index = options.findIndex(
    (l) => l.slug.toLowerCase() === slug.toLowerCase(),
  );
  if (index < 0) throw new Error("Unknown league");
  return {
    seasons,
    active_season,
    revision: Number(leagues.results[index].season_revision),
    league: options[index],
    leagues: options,
    divisions: divisions.results.map((r) => ({
      id: String(r.division_key),
      sort_order: Number(r.sort_order),
      name: String(r.name),
    })),
    teams: catalog.results.map((r) => ({
      id: String(r.team_key),
      name: String(r.display_name),
      database_name: String(r.name),
      sportsengine_name: String(r.se_name),
      abbreviation: String(r.abbreviation ?? ""),
      active: !!r.active,
      defaultDivision: String(r.division_key ?? ""),
      imagePath: String(r.logo_url ?? ""),
    })),
  };
}
export function published(state: State): Config {
  return {
    active_season: state.active_season,
    seasons: Object.fromEntries(
      Object.entries(state.seasons).filter(([, s]) => !s.draft),
    ),
  };
}
export async function runtime(db: D1Database) {
  const state = await readConfig(db);
  const league = Object.fromEntries(state.divisions.map((d) => [d.id, d]));
  const { active_season: activeKey, seasons } = published(state);
  const divisionTags: Record<string, Record<string, string>> = {};
  for (const s of Object.values(seasons)) {
    divisionTags[s.subseason] = Object.fromEntries(
      Object.entries(s.divisions).map(([key, d]) => [
        league[key].name,
        d.standings_id,
      ]),
    );
  }
  const s = seasons[activeKey];
  const feeds: Record<string, string> = {};
  const teams = Object.entries(s.divisions).flatMap(([key, d]) => {
    const group = league[key];
    feeds[group.name] = d.calendar_tags!;
    return Object.entries(d.team_ids).map(([code, id]) => {
      const team = state.teams.find((t) => t.id === code)!;
      return {
        division: group.name,
        id,
        name: team.database_name ?? team.name,
        sheetName: team.sportsengine_name ?? team.name,
      };
    });
  });
  return {
    divisionTags,
    activeSeason: { ...s, teams, feeds, tags: divisionTags[s.subseason] },
  };
}
