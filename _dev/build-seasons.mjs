import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { parse } from "yaml";
import assert from "node:assert/strict";
const read = (name) =>
  parse(
    readFileSync(new URL("../_data/" + name + ".yml", import.meta.url), "utf8"),
  );
const { active_season, seasons } = read("season_config");
const league = read("league_structure");
assert(
  seasons[active_season] && !seasons[active_season].draft,
  "Invalid active season",
);
const config = {};
const used = new Set();
for (const [key, season] of Object.entries(seasons)) {
  if (season.draft) continue;
  const { name, subseason, playoff_subseason } = season;
  assert(
    /^[a-z0-9_-]+$/i.test(key) &&
      name &&
      /^\d+$/.test(subseason) &&
      !used.has(String(subseason)),
    key,
  );
  used.add(String(subseason));
  const teams = [],
    tags = {},
    feeds = {};
  for (const [division, group] of Object.entries(season.divisions)) {
    const { name: divisionName, teams: catalog } = league[division];
    assert(
      /^\d+(,\d+)*$/.test(group.calendar_tags) &&
        group.calendar_tags.split(",")[0] === String(group.standings_id),
      division,
    );
    tags[divisionName] = String(group.standings_id);
    feeds[divisionName] = group.calendar_tags;
    for (const [code, id] of Object.entries(group.team_ids)) {
      const team = catalog.find((t) => t.id === code);
      assert(
        team && /^\d+$/.test(id) && !teams.some((t) => t.id === String(id)),
        key + " " + code,
      );
      teams.push({
        division: divisionName,
        id: String(id),
        name: team.database_name ?? team.name,
        sheetName: team.sportsengine_name ?? team.name,
      });
    }
  }
  assert(
    teams.length && (!playoff_subseason || /^\d+$/.test(playoff_subseason)),
    key,
  );
  config[key] = {
    name,
    subseason: String(subseason),
    playoff: playoff_subseason ? String(playoff_subseason) : null,
    teams,
    tags,
    feeds,
    archive: season.archive ?? {},
  };
}
const file = new URL("../workers/seasons.generated.ts", import.meta.url);
const output =
  "// Generated from _data by npm run config:seasons.\nexport const activeKey = " +
  JSON.stringify(active_season) +
  ";\nexport const seasons = " +
  JSON.stringify(config, null, 2) +
  ";\nexport const catalog = " +
  JSON.stringify(league, null, 2) +
  ";\n";
if (!existsSync(file) || readFileSync(file, "utf8") !== output)
  writeFileSync(file, output);
