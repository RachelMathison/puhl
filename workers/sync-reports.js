// Only the scheduled importer uses the SportsEngine adapters. No request-time fallback.
import standings from './standings-worker.js';
import players from './player-stats-worker.js';
import teams from './team-stats-worker.js';

import { divisionTags as divisions } from './season-tags.js';

async function get(adapter, params) {
  const response = await adapter.fetch(new Request('https://sync.local/?' + new URLSearchParams(params)));
  const data = await response.json();
  if (!response.ok || data.errors?.length) throw new Error(data.error || data.errors?.[0]?.error || 'Invalid report');
  return data;
}

export async function syncReports(db, subseason) {
  const {results} = await db.prepare(`SELECT d.name, ds.division_season_id ds, ts.team_season_id ts,
    ts.se_team_id id, EXISTS(SELECT 1 FROM game_teams gt JOIN games g USING(game_id)
      WHERE gt.team_season_id=ts.team_season_id AND g.status='FINAL' AND g.game_type='regular') played
    FROM team_seasons ts JOIN division_seasons ds USING(division_season_id)
    JOIN divisions d USING(division_id) JOIN seasons s USING(season_id) JOIN leagues l ON l.league_id=s.league_id
    WHERE l.code='PUHL' AND s.se_subseason_id=?`).bind(subseason).all();
  if (!results.length || !divisions[subseason]) throw new Error('Missing season setup: ' + subseason);
  const report = {subseason, divisions:0, teams:0, errors:[]};
  for (const [name,team] of Object.entries(divisions[subseason])) {
    const members = results.filter(r=>r.name===name);
    try {
      const rows = await get(standings,{team,subseason});
      if (rows.length!==members.length || !rows.every(r=>r.Team && r.PTS!=null)) throw new Error('Incomplete standings');
      await db.prepare(`INSERT INTO division_reports(division_season_id,se_division_id,standings) VALUES(?,?,?)
        ON CONFLICT(division_season_id) DO UPDATE SET standings=excluded.standings,synced_at=CURRENT_TIMESTAMP`)
        .bind(members[0].ds,team,JSON.stringify(rows)).run();
      report.divisions++;
    } catch(e) { report.errors.push(name + ': ' + e.message); }
  }
  for (const row of results) {
    try {
      const params = {subseason,team_ids:row.id};
      const p = await get(players,params);
      const t = await get(teams,params);
      if (row.played && (!t.teams[0]?.stats?.team || !(p.skaters.length+p.goalies.length)))
        throw new Error('Incomplete season totals');
      const result = await db.prepare(`INSERT INTO team_reports(team_season_id,player_stats,team_stats) VALUES(?,?,?)
        ON CONFLICT(team_season_id) DO UPDATE SET player_stats=excluded.player_stats,
          team_stats=excluded.team_stats,synced_at=CURRENT_TIMESTAMP
        WHERE (json_array_length(excluded.team_stats,'$.teams')>0 OR json_array_length(team_stats,'$.teams')=0)
          AND (json_array_length(excluded.player_stats,'$.skaters')>0 OR json_array_length(player_stats,'$.skaters')=0)
          AND (json_array_length(excluded.player_stats,'$.goalies')>0 OR json_array_length(player_stats,'$.goalies')=0)`)
        .bind(row.ts,JSON.stringify(p),JSON.stringify(t)).run();
      if (!result.meta.changes) throw new Error('Kept previous totals after empty response');
      report.teams++;
    } catch(e) { report.errors.push(row.id + ': ' + e.message); }
  }
  return report;
}
