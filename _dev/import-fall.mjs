// One historical season. Keep these IDs independent of the live site's active season.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { parseStatTables } from '../workers/player-stats-worker.js';
import { parseScoreSheet } from '../workers/score-sheet-worker.js';

const origin = 'https://wicadulthockey.sportngin.com';
const cache = '_dev/.wrangler/fall';
mkdirSync(cache, { recursive: true });
const teams = [
  ['Competitive', 'Bushtits', '10598437'],
  ['Competitive', 'Eagles', '10598436', 'Spread Eagles'],
  ['Competitive', 'Hooters', '10598438'],
  ['Competitive', 'Imperial Shags', '10598435', 'Shags'],
  ['Recreational', 'Boobies', '10598440'],
  ['Recreational', 'Golden Coqs', '10598442'],
  ['Recreational', 'Flamingos', '10598441'],
  ['Recreational', "Flying V's", '10598443'],
  ['Novice', 'Penguins', '10598445', 'Chinstrap Penguins'],
  ['Novice', 'Two Cans', '10598444'],
  ['Novice', 'Pigeons', '10598447'],
  ['Novice', 'Honkers', '10598446']
].map(([division, name, id, sheetName = name]) => ({ division, name, id, sheetName }));

async function source(key, path) {
  const file = cache + '/' + key + '.html';
  if (!existsSync(file)) {
    const response = await fetch(origin + path, { signal: AbortSignal.timeout(30000) });
    assert(response.ok, path + ': ' + response.status);
    const html = await response.text();
    assert(html.includes('</html>'), 'Incomplete source ' + path);
    writeFileSync(file, html);
  }
  return readFileSync(file, 'utf8');
}

const games = new Map();
const registrations = new Map();
const profileId = url => url.match(/\/roster_players\/(\d+)/)[1];
for (const team of teams) {
  for (const [type, sub, prefix] of [['regular','964738','s'], ['playoff','966525','a']]) {
    const path = '/schedule/team_instance/' + team.id + '?subseason=' + sub;
    const html = await source(prefix + team.id, path);
    assert(html.includes('Fall 2026') && html.includes(path), path);
    for (const [, id] of html.matchAll(/id="game_list_row_(\d+)"/g)) {
      if (!games.has(id)) games.set(id, { id, type, sub, teams: [] });
      const game = games.get(id);
      assert.equal(game.type, type);
      game.teams.push(team);
    }
  }
  const html = await source('p' + team.id, '/stats/print/' + team.id +
    '?tab=team_instance_player_stats&subseason=964738');
  const stats = parseStatTables(html, origin);
  for (const line of [...stats.skaters, ...stats.goalies]) {
    const id = profileId(line.profileUrl);
    const player = registrations.get(id) ?? { id, team, line };
    assert.equal(player.team.id, team.id);
    player[line.sv !== undefined ? 'goalie' : 'skater'] = line;
    registrations.set(id, player);
  }
  const schedule = await source('s' + team.id);
  const rosterPath = schedule.match(/\/roster\/show\/\d+\?subseason=964738/)[0];
  const roster = await source('r' + team.id, rosterPath);
  const rosterIds = new Set([...roster.matchAll(/roster_players\/(\d+)/g)].map(m => m[1]));
  assert(rosterIds.size > 0);
  for (const id of rosterIds) assert.equal(registrations.get(id)?.team.id, team.id);
}
assert.equal(games.size, 89);
assert.equal(registrations.size, 206);

for (const game of games.values()) {
  const { id, sub } = game;
  assert.equal(new Set(game.teams).size, 2);
  assert.equal(game.teams[0].division, game.teams[1].division);
  const path = '/game/game_sheet/' + id;
  const sheet = parseScoreSheet(await source('g' + id, path), id, origin + path);
  assert.match(sheet.status, /^Final(\/(SO|OT))?$/i);
  assert.equal(sheet.teams.length, 2);
  game.start = new Date(sheet.date + ' ' + sheet.time).toISOString();
  assert.match(game.start, /^2026-(09|10|11|12)-/);
  game.sheet = sheet;
  game.fetched = statSync(cache + '/g' + id + '.html').mtime.toISOString();
  // The printable sheet has no player links. Only use IDs on this game's box score.
  const box = await source('b' + id, '/game/show/' + id + '?subseason=' + sub);
  const ids = [...box.matchAll(/roster_players\/(\d+)/g)].map(m => m[1]);
  for (const t of sheet.teams) {
    const team = game.teams.find(x => x.sheetName === t.name);
    assert(team && Number.isInteger(t.score), id + ' ' + t.name);
    for (const line of [...t.skaters, ...t.goalies]) {
      const matches = new Set(ids.filter(key => {
        const p = registrations.get(key);
        return p?.team === team && p.line.name === line.name && p.line.number === line.number;
      }));
      assert.equal(matches.size, 1, 'Ambiguous registration in game ' + id);
      line.sePlayerId = [...matches][0];
      ids.splice(ids.indexOf(line.sePlayerId), 1);
    }
  }
  assert.equal(ids.length, 0);
  game.payload = JSON.stringify(sheet);
  game.hash = createHash('sha256').update(game.payload).digest('hex');
}
console.log('Verified', games.size, 'finals and', registrations.size, 'registrations');

const proxy = await getPlatformProxy({
  configPath: '_dev/wrangler.jsonc', persist: { path: '_dev/.wrangler/state/v3' }, remoteBindings: false
});
try {
  const db = proxy.env.DB;
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
  const one = (sql, ...args) => stmt(sql, ...args).first();
  const { league_id } = await one("SELECT league_id FROM leagues WHERE code='PUHL'");
  const { season_id } = await one(`INSERT INTO seasons(league_id,name,se_subseason_id)
    VALUES (?, 'Fall 2026','964738') ON CONFLICT(league_id,name)
    DO UPDATE SET name=excluded.name WHERE se_subseason_id='964738' RETURNING season_id`, league_id);
  for (const t of teams) {
    const { division_id } = await one('SELECT division_id FROM divisions WHERE league_id=? AND name=?', league_id,t.division);
    await stmt('INSERT INTO division_seasons(league_id,division_id,season_id) VALUES(?,?,?) ON CONFLICT DO NOTHING',
      league_id,division_id,season_id).run();
    const { division_season_id } = await one('SELECT division_season_id FROM division_seasons WHERE division_id=? AND season_id=?',division_id,season_id);
    t.ds = division_season_id;
    const existing = await one(`SELECT team_season_id, name FROM team_seasons JOIN teams USING(team_id)
      WHERE division_season_id=? AND se_team_id=?`,t.ds,t.id);
    if (existing) {
      assert.equal(existing.name,t.name);
      t.ts = existing.team_season_id;
    } else {
      const [, added] = await db.batch([
        stmt('INSERT INTO teams(name) VALUES(?)',t.name),
        stmt('INSERT INTO team_seasons(division_season_id,team_id,se_team_id) VALUES(?,last_insert_rowid(),?) RETURNING team_season_id',t.ds,t.id)
      ]);
      t.ts = added.results[0].team_season_id;
    }
  }
  const players = [...registrations.values()];
  const rows = await db.batch(players.map(({team,id,line}) => stmt(`
    INSERT INTO roster_players(team_season_id,se_player_id,roster_name,jersey_number,profile_url)
    VALUES(?,?,?,?,?) ON CONFLICT(team_season_id,se_player_id) DO UPDATE SET
    roster_name=excluded.roster_name,jersey_number=excluded.jersey_number,profile_url=excluded.profile_url
    RETURNING roster_id`,team.ts,id,line.name,line.number ?? null,line.profileUrl)));
  rows.forEach((r,i) => players[i].rid = r.results[0].roster_id);

  let added = 0;
  for (const g of games.values()) {
    const { id, sheet, type, start, fetched, hash, payload } = g;
    const ds = g.teams[0].ds;
    const existing = await one(`SELECT division_season_id,content_hash FROM games LEFT JOIN game_snapshots USING(game_id)
      WHERE se_game_id=? ORDER BY snapshot_id DESC LIMIT 1`,id);
    if (existing) {
      assert(existing.division_season_id === ds && existing.content_hash === hash, 'Review changed game ' + id);
      continue;
    }
    const batch = [stmt(`INSERT INTO games(se_game_id,division_season_id,start_time,location,game_type,status,result_type,last_synced_at)
      VALUES(?,?,?,?,?,'FINAL',?,?)`,id,ds,start,sheet.location,type,sheet.status.split('/')[1] ?? 'REG',fetched),
      stmt(`INSERT INTO game_snapshots(game_id,source_url,payload,content_hash,fetched_at,parser_version)
        VALUES(last_insert_rowid(),?,?,?,?,1)`,sheet.sourceUrl,payload,hash,fetched)];
    for (const t of sheet.teams) {
      const ts = g.teams.find(x => x.sheetName === t.name).ts;
      batch.push(stmt(`INSERT INTO game_teams(game_id,division_season_id,team_season_id,side,score,shots,pp_goals,pp_opportunities,pim)
        VALUES((SELECT game_id FROM games WHERE se_game_id=?),?,?,?,?,?,?,?,?)`,
        id,ds,ts,t.side,t.score,t.shotsOnGoal,t.powerPlay?.goals ?? null,t.powerPlay?.opportunities ?? null,t.penaltyMinutes));
      const insert = (table, ...values) => batch.push(stmt(`INSERT INTO ${table}
        SELECT game_team_id,${values.map(() => '?').join(',')} FROM game_teams JOIN games USING(game_id)
        WHERE se_game_id=? AND team_season_id=?`,...values,id,ts));
      for (const key of new Set([...Object.keys(t.periods), ...Object.keys(t.shotsOnGoalByPeriod)])) {
        const kind = key === 'SO' ? 'SO' : key.startsWith('OT') ? 'OT' : 'REG';
        insert('game_periods',kind,Number(key.replace(/^(OT|SO)/,'')) || 1,t.periods[key] ?? null,t.shotsOnGoalByPeriod[key] ?? null);
      }
      for (const p of t.skaters) insert('game_skaters',ts,registrations.get(p.sePlayerId).rid,p.number,p.goals,p.assists,p.ppg,p.ppa,p.pim,p.gwg);
      for (const p of t.goalies) {
        const [m,s] = p.minutes.split(':').map(Number);
        insert('game_goalies',ts,registrations.get(p.sePlayerId).rid,p.number,m*60+s,p.shots,p.saves,p.decision);
      }
    }
    await db.batch(batch);
    added++;
  }
  console.log('Added',added,'games');
  // Compare official totals without changing any game or deciding which stats count.
  async function differences(role, fields, columns, skip = '') {
    const { results } = await stmt(`SELECT roster_id,count(*) gp,${columns}
      FROM game_${role}s JOIN game_teams USING(game_team_id) JOIN games USING(game_id)
      JOIN division_seasons ds ON ds.division_season_id=games.division_season_id
      WHERE season_id=? AND game_type='regular' AND se_game_id<>? GROUP BY roster_id`,season_id,skip).all();
    const byId = new Map(results.map(r => [r.roster_id, r]));
    return players.filter(p => p[role] && fields.some(k =>
      (byId.get(p.rid)?.[k] ?? 0) !== p[role][k])).length;
  }
  for (const skip of ['', '45762874']) {
    const skaters = await differences('skater',['gp','g','a','pim'],
      'sum(goals) g,sum(assists) a,sum(game_skaters.pim) pim',skip);
    const goalies = await differences('goalie',['gp','sog','sv'],
      'sum(shots_against) sog,sum(saves) sv',skip);
    console.log('Regular-season mismatches', { excludedForComparison: skip || 'none', skaters, goalies });
  }
  assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
} finally {
  await proxy.dispose();
}
