import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseRoster } from "../workers/current-sync.ts";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync("workers/migrations/0001_initial.sql", "utf8"));
for (const name of [
  "0002_remove_scheduled_placeholders",
  "0003_season_config",
  "0004_team_activity",
  "0005_default_division",
  "0006_season_division_changes",
  "0007_league_catalog",
])
  db.exec(readFileSync("workers/migrations/" + name + ".sql", "utf8"));
db.exec(`INSERT INTO players VALUES(42,'Existing');
  INSERT INTO team_roster(team_season_id,player_id,roster_name)
  VALUES(1,42,'Existing'),(1,NULL,'Alex Smith');`);
const upsert =
  db.prepare(`INSERT INTO team_roster(team_season_id,se_player_id,roster_name)
  VALUES(2,?,?) ON CONFLICT(team_season_id,se_player_id)
  DO UPDATE SET roster_name=excluded.roster_name`);
upsert.run("100", "Alex J Smith");
upsert.run("101", "Alex Jones");
const identities = () =>
  db
    .prepare(
      "SELECT player_id,career_id FROM player_identities ORDER BY player_id",
    )
    .all()
    .map((r) => [r.player_id, r.career_id]);
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 44],
  [45, 45],
]);
db.exec(
  "INSERT INTO player_links(player_id,other_player_id) VALUES(44,43),(45,44)",
);
upsert.run("100", "Alex J. Smith");
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 43],
  [45, 43],
]);
assert.equal(
  db.prepare("SELECT player_id FROM team_roster WHERE se_player_id='100'").get()
    .player_id,
  44,
);
const link = db.prepare(
  "INSERT INTO player_links(player_id,other_player_id) VALUES(?,?)",
);
for (const pair of [
  [43, 44],
  [42, 42],
  [42, 999],
])
  assert.throws(() => link.run(...pair), /constraint/i);
db.exec("DELETE FROM player_links WHERE player_id=45");
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 43],
  [45, 45],
]);
upsert.run("101", "Alex Smith");
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 43],
  [45, 43],
]);
db.exec("DELETE FROM player_links");
upsert.run("101", " ALEX  Smith - (G)");
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 44],
  [45, 43],
]);
db.exec("INSERT INTO player_name_exclusions VALUES(45)");
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 44],
  [45, 45],
]);
link.run(44, 45);
assert.deepEqual(identities(), [
  [42, 42],
  [43, 43],
  [44, 44],
  [45, 44],
]);
const roster = parseRoster(`<tr id="roster_player_101">
  <td class="name"><a href="/roster_players/101">Alex Smith - (A)</a></td>
  <td class="position">G</td></tr>`);
assert.equal(roster[0].position, "goalie");
assert.equal(roster[0].number, null);
assert.equal(roster[0].captainRole, "A");
db.prepare(
  "UPDATE team_roster SET position=?, captain_role=? WHERE player_id=45",
).run(roster[0].position, roster[0].captainRole);
assert.deepEqual(
  db
    .prepare(
      `SELECT position FROM team_roster JOIN player_identities USING(player_id)
  WHERE career_id=44 ORDER BY player_id`,
    )
    .all()
    .map((r) => r.position),
  ["skater", "goalie"],
);
assert.throws(
  () => db.exec("UPDATE team_roster SET captain_role='X'"),
  /constraint/i,
);
db.exec(`INSERT INTO leagues(league_id,code,name,slug) VALUES(2,'TEST','Test','test');
INSERT INTO divisions(division_id,league_id,name,division_key) VALUES(20,2,'Competitive','comp');
INSERT INTO seasons(season_id,league_id,season_key,name,status) VALUES(20,2,'spring_2027','Spring 2027','active');
INSERT INTO division_seasons(division_season_id,league_id,division_id,season_id) VALUES(20,2,20,20);
INSERT INTO teams(team_id,league_id,team_key,name,display_name,se_name) VALUES(20,2,'test','Test','Test','Test');
INSERT INTO team_seasons(team_season_id,league_id,division_season_id,team_id,se_team_id) VALUES(30,2,20,20,'900');
INSERT INTO team_roster(team_season_id,player_id,roster_name) VALUES(30,42,'Existing'),(30,NULL,'Alex J. Smith');`);
assert.throws(
  () =>
    db.exec(
      "INSERT INTO team_seasons(league_id,division_season_id,team_id,se_team_id) VALUES(2,20,1,'999')",
    ),
  /constraint/i,
);
assert.equal(
  db
    .prepare(
      "SELECT COUNT(DISTINCT ts.league_id) n FROM team_roster JOIN team_seasons ts USING(team_season_id) WHERE player_id=42",
    )
    .get().n,
  2,
);
assert.equal(
  db.prepare("SELECT career_id FROM player_identities WHERE player_id=46").get()
    .career_id,
  46,
);
console.log("Identity and team-season role checks passed");
