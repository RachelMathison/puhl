// Public PUHL read API. All data comes from D1, including on a cache miss.
import { divisionTags } from './season-tags.js';
const hosts = new Set(['schedule-worker','standings-worker','score-sheet','puhl-stats-teams','puhl-stats-players']);
const scope = `FROM division_seasons ds
  JOIN divisions d USING(division_id) JOIN seasons s USING(season_id)
  JOIN leagues l ON l.league_id=ds.league_id`;

function fail(status, error) {
  return Response.json({error}, {status});
}

function escapeIcs(value) {
  return String(value ?? '').replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,'\\$&');
}

function calendar(rows) {
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//PUHL//Game schedule//EN'];
  const utc = date => new Date(date).toISOString().replace(/[-:]/g,'').replace('.000','');
  for (const g of rows) {
    lines.push('BEGIN:VEVENT','UID:game-'+g.id+'@puhl.portland.hockey',
      'DTSTAMP:'+utc(g.updated || g.start),'DTSTART:'+utc(g.start),
      'SUMMARY:'+escapeIcs(g.away+' at '+g.home),'LOCATION:'+escapeIcs(g.location),
      'URL:https://wicadulthockey.sportngin.com/game/show/'+g.id,'END:VEVENT');
  }
  lines.push('END:VCALENDAR','');
  return new Response(lines.join('\r\n'), {headers:{'Content-Type':'text/calendar; charset=utf-8'}});
}

async function stats(db, params, season, playerMode) {
  const raw = params.get('team_ids');
  if (raw!==null && !/^\d+(,\d+)*$/.test(raw)) return fail(400,'Invalid team_ids');
  const ids = raw===null ? [] : [...new Set(raw.split(','))];
  const field = playerMode ? 'player_stats' : 'team_stats';
  const {results} = await db.prepare(`SELECT ts.se_team_id id,r.${field} payload
    ${scope} JOIN team_seasons ts USING(division_season_id)
    LEFT JOIN team_reports r USING(team_season_id)
    WHERE l.code='PUHL' AND s.se_subseason_id=?
    AND (?='[]' OR ts.se_team_id IN (SELECT value FROM json_each(?)))
    ORDER BY ts.team_season_id`).bind(season,JSON.stringify(ids),JSON.stringify(ids)).all();
  if (!results.length || (ids.length && results.length!==ids.length)) return fail(404,'Unknown season or team');
  const data = playerMode ? {skaters:[],goalies:[],errors:[]} : {league:null,season:null,teams:[],errors:[]};
  for (const row of results.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id))) {
    if (!row.payload) {
      data.errors.push({teamId:row.id,error:'Report has not synced'});
      continue;
    }
    const report = JSON.parse(row.payload);
    if (playerMode) {
      data.skaters.push(...report.skaters);
      data.goalies.push(...report.goalies);
    } else {
      data.league ||= report.league;
      data.season ||= report.season;
      data.teams.push(...report.teams);
    }
  }
  return Response.json(data,{status:data.errors.length===results.length?503:200});
}

async function query(url,db) {
  const [path, pathId] = url.pathname.split('/').slice(1);
  const route = path || url.hostname.split('.')[0];
  const p = url.searchParams;
  const season = p.get('subseason');
  if (route==='seasons') {
    const {results} = await db.prepare(`SELECT s.name season,s.se_subseason_id subseason,
      d.name division,r.se_division_id tag,ts.se_team_id teamId,t.name team
      ${scope} JOIN team_seasons ts USING(division_season_id) JOIN teams t USING(team_id)
      LEFT JOIN division_reports r USING(division_season_id)
      WHERE l.code='PUHL' ORDER BY s.season_id DESC,d.division_id,t.name`).all();
    return Response.json(results.map(row=>({...row,tag:row.tag ?? divisionTags[row.subseason]?.[row.division]})));
  }
  if (!hosts.has(route)) return fail(404,'Unknown API');
  if (route==='score-sheet') {
    const id = p.get('id') ?? pathId;
    if (!/^\d+$/.test(id)) return fail(400,'Provide a numeric game ID');
    const row = await db.prepare(`SELECT snap.payload ${scope} JOIN games g USING(division_season_id)
      JOIN game_snapshots snap USING(game_id) WHERE l.code='PUHL' AND g.se_game_id=?
      ORDER BY snap.snapshot_id DESC LIMIT 1`).bind(id).first();
    return row ? new Response(row.payload,{headers:{'Content-Type':'application/json; charset=utf-8'}})
      : fail(404,'No scoresheet published for this game');
  }
  if ((season!==null || route!=='schedule-worker') && !/^\d+$/.test(season)) return fail(400,'Provide a numeric subseason');
  if (route.startsWith('puhl-stats-')) return stats(db,p,season,route==='puhl-stats-players');
  const standings = route==='standings-worker';
  const tags = p.get(standings?'team':'tags');
  if (!(standings ? /^\d+$/ : /^\d+(,\d+)*$/).test(tags)) return fail(400,'Invalid division identifier');
  const tag = tags.split(',')[0];
  const sub = season ?? Object.keys(divisionTags).find(key=>Object.values(divisionTags[key]).includes(tag));
  const name = Object.keys(divisionTags[sub] ?? {}).find(key=>divisionTags[sub][key]===tag);
  if (!name) return fail(404,'Unknown division or season');
  const division = await db.prepare(`SELECT ds.division_season_id id,r.standings
    ${scope} LEFT JOIN division_reports r USING(division_season_id)
    WHERE l.code='PUHL' AND d.name=? AND s.se_subseason_id=?`)
    .bind(name,sub).first();
  if (!division) return fail(404,'Unknown division or season');
  if (standings) return division.standings ? Response.json(JSON.parse(division.standings))
    : fail(503,'Standings have not synced');
  const {results} = await db.prepare(`SELECT g.se_game_id id,g.start_time start,g.last_synced_at updated,g.location,
    max(CASE WHEN gt.side='away' THEN t.name END) away,max(CASE WHEN gt.side='home' THEN t.name END) home
    FROM games g JOIN game_teams gt USING(game_id) JOIN team_seasons ts USING(team_season_id)
    JOIN teams t USING(team_id) WHERE g.division_season_id=? AND g.status!='CANCELLED'
    GROUP BY g.game_id HAVING count(*)=2 ORDER BY g.start_time`).bind(division.id).all();
  return calendar(results);
}

export default {
  async fetch(request,env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      || /^https?:\/\/((www|puhl)\.)?portland\.hockey$/.test(origin)
      || /^https?:\/\/(www\.)?darkknightshockey\.com$/.test(origin);
    let response;
    try {
      if (request.method==='OPTIONS') response = new Response(null,{status:204});
      else if (!['GET','HEAD'].includes(request.method)) response = fail(405,'Read-only API');
      else response = await query(new URL(request.url),env.DB);
    } catch (error) {
      console.error('D1 read failed',error);
      response = fail(503,'Database temporarily unavailable');
    }
    if (allowed) response.headers.set('Access-Control-Allow-Origin',origin);
    response.headers.set('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers','Content-Type');
    response.headers.set('Vary','Origin');
    response.headers.set('Cache-Control',response.ok?'public, max-age=60':'no-store');
    if (request.method==='HEAD') return new Response(null,{status:response.status,headers:response.headers});
    return response;
  }
};
