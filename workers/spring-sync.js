import { textContent as text, parseScoreSheet } from './score-sheet-worker.js';

const origin = 'https://wicadulthockey.sportngin.com';
const sub = '969992';
const season = 'Spring 2027';
const teams = [
  ['Competitive',10707408,'Bushtits'], ['Competitive',10707409,'Eagles','Spread Eagles'],
  ['Competitive',10707410,'Hooters'], ['Competitive',10707411,'Imperial Shags','Shags'],
  ['Competitive',10707430,'Scissor Tailed'],
  ['Recreational',10707412,'Boobies'], ['Recreational',10707413,'Golden Coqs'],
  ['Recreational',10707414,'Flamingos'], ['Recreational',10707415,"Flying V's"],
  ['Novice',10707416,'Penguins','Chinstrap Penguins'], ['Novice',10707417,'Honkers'],
  ['Novice',10707418,'Pigeons'], ['Novice',10707419,'Two Cans']
];

function check(ok, message) {
  if (!ok) throw new Error(message);
}

async function read(path) {
  const res = await fetch(origin + path, { signal: AbortSignal.timeout(20000) });
  check(res.ok, path + ' HTTP ' + res.status);
  return res.text();
}

export function parseRoster(html) {
  const players = [];
  for (const [,id,row] of html.matchAll(/<tr\b[^>]*id="roster_player_(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const field = key => text(row.match(new RegExp('<td class="' + key + '"[^>]*>([\\s\\S]*?)</td>','i'))?.[1]);
    const name = field('name');
    check(name && row.includes('/roster_players/' + id), 'Invalid roster row ' + id);
    players.push({ id, name, number: field('number') || null });
  }
  check(players.length || /No players currently found on this roster/i.test(html), 'Unexpected roster format');
  return players;
}

function parseSchedule(html, team) {
  const title = text(html.match(/<title>(.*?)<\/title>/i)?.[1]);
  check(title.includes(season) && title.endsWith(' - ' + team.label), 'Wrong schedule ' + title);
  const page = html.match(/teamPage-(\d+)/)?.[1];
  check(page, 'Missing team page');
  const games = [];
  for (const [,id,classes,row] of html.matchAll(/<tr id="game_list_row_(\d+)" class="([^"]+)">([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>text(m[1]));
    const opponent = text(row.match(/class="teamName"[^>]*>(.*?)<\/a>/)?.[1]);
    check(cells.length >= 5 && opponent && row.includes('/game/show/' + id + '?subseason=' + sub), 'Invalid game ' + id);
    const date = cells[0].replace(/^\w+ /,'') + ' 2027';
    const scheduled = classes.includes('scheduled');
    const start = scheduled ? new Date(date + ' ' + cells[4]).toISOString() : null;
    games.push({ id, team, opponent, side: cells[2].startsWith('@') ? 'away' : 'home',
      start, location: cells[3], complete: classes.includes('completed') });
  }
  check(games.length, 'No schedule rows');
  return { games, page };
}

async function setup(db) {
  const sql = (q,...args) => db.prepare(q).bind(...args);
  const { league_id } = await db.prepare("SELECT league_id FROM leagues WHERE code='PUHL'").first();
  await sql('INSERT INTO seasons(league_id,name,se_subseason_id) VALUES(?,?,?) ON CONFLICT DO NOTHING',league_id,season,sub).run();
  const { season_id } = await sql('SELECT season_id FROM seasons WHERE league_id=? AND name=? AND se_subseason_id=?',league_id,season,sub).first();
  await sql('INSERT INTO division_seasons(league_id,division_id,season_id) SELECT league_id,division_id,? FROM divisions WHERE league_id=? AND name IN (?,?,?) ON CONFLICT DO NOTHING',
    season_id,league_id,'Competitive','Recreational','Novice').run();
  const list = [];
  for (const [division,id,name,label=name] of teams) {
    const { ds } = await sql('SELECT division_season_id ds FROM division_seasons JOIN divisions USING(division_id) WHERE season_id=? AND name=?',season_id,division).first();
    const previous = await sql("SELECT DISTINCT team_id FROM teams JOIN team_seasons USING(team_id) JOIN division_seasons USING(division_season_id) WHERE league_id=? AND name=?",league_id,name).all();
    check(previous.results.length <= 1,'Ambiguous team ' + name);
    const tid = previous.results[0]?.team_id;
    const batch = [];
    if (!tid) batch.push(sql('INSERT INTO teams(name) VALUES(?)',name));
    batch.push(sql('INSERT INTO team_seasons(division_season_id,team_id,se_team_id) VALUES(?,coalesce(?,last_insert_rowid()),?) ON CONFLICT DO NOTHING',ds,tid ?? null,String(id)));
    batch.push(sql('SELECT team_season_id ts FROM team_seasons JOIN teams USING(team_id) WHERE division_season_id=? AND se_team_id=? AND name=?',ds,String(id),name));
    const [{ts}] = (await db.batch(batch)).at(-1).results;
    list.push({ id, label, ds, ts });
  }
  return list;
}

// Only publish games confirmed by both teams. Missing rows never delete history.
async function update(db, report, load, now, runId) {
  const sql = (q,...args) => db.prepare(q).bind(...args);
  const list = await setup(db);
  const games = new Map();
  for (const team of list) {
    try {
      const schedule = parseSchedule(await load('/schedule/team_instance/' + team.id + '?subseason=' + sub),team);
      for (const row of schedule.games) {
        if (!games.has(row.id)) games.set(row.id,[]);
        games.get(row.id).push(row);
      }
      const html = await load('/roster/show/' + schedule.page + '?subseason=' + sub);
      const title = text(html.match(/<title>(.*?)<\/title>/i)?.[1]);
      check(title.includes(season) && title.startsWith(team.label + ' -'), 'Wrong roster ' + title);
      const players = parseRoster(html);
      if (!players.length) report.pending.push(team.label);
      else await db.batch(players.map(p => sql(`INSERT INTO roster_players
        (team_season_id,se_player_id,roster_name,jersey_number,profile_url) VALUES(?,?,?,?,?)
        ON CONFLICT(team_season_id,se_player_id) DO UPDATE SET
        roster_name=excluded.roster_name,jersey_number=excluded.jersey_number,profile_url=excluded.profile_url
        WHERE roster_name IS NOT excluded.roster_name OR jersey_number IS NOT excluded.jersey_number
          OR profile_url IS NOT excluded.profile_url`,
        team.ts,p.id,p.name,p.number,origin + '/roster_players/' + p.id)));
      report.registrations += players.length;
    } catch (e) { report.errors.push(team.label + ': ' + e.message); }
  }
  const current = await sql(`SELECT g.* FROM games g JOIN division_seasons USING(division_season_id)
    JOIN seasons USING(season_id) JOIN leagues ON leagues.league_id=seasons.league_id
    WHERE leagues.code='PUHL' AND se_subseason_id=?`,sub).all();
  const known = new Map(current.results.map(g=>[g.se_game_id,g]));
  const due = [];
  for (const [id,rows] of games) {
    try {
      const [a,b] = rows;
      check(rows.length===2 && a.team.ds===b.team.ds && a.side!==b.side &&
        a.team.label===b.opponent && b.team.label===a.opponent && a.start===b.start &&
        a.location===b.location && a.complete===b.complete, 'Schedule conflict');
      const old = known.get(id);
      check(!old || old.division_season_id===a.team.ds, 'Changed division');
      if (old?.status==='FINAL') {
        const age = now - Date.parse(old.finalized_at);
        const checked = Date.parse(old.last_synced_at) - Date.parse(old.finalized_at);
        if ([1,7].some(days=>age>=days*86400000 && checked<days*86400000)) due.push({id,rows,old});
      } else if (a.complete) due.push({id,rows,old});
      else {
        check(a.start,'Unrecognized status');
        if (old?.start_time!==a.start || old?.location!==a.location) {
          const batch = [sql(`INSERT INTO games(se_game_id,division_season_id,start_time,location,game_type,status,last_synced_at)
            VALUES(?,?,?,?,'regular','SCHEDULED',?) ON CONFLICT(se_game_id) DO UPDATE SET
            start_time=excluded.start_time,location=excluded.location,last_synced_at=excluded.last_synced_at
            WHERE games.division_season_id=excluded.division_season_id AND games.status='SCHEDULED'`,
            id,a.team.ds,a.start,a.location,now.toISOString())];
          for (const r of rows) batch.push(sql(`INSERT INTO game_teams(game_id,division_season_id,team_season_id,side)
            SELECT game_id,division_season_id,?,? FROM games WHERE se_game_id=? AND division_season_id=?
            ON CONFLICT(game_id,side) DO UPDATE SET team_season_id=excluded.team_season_id`,r.team.ts,r.side,id,r.team.ds));
          const [result] = await db.batch(batch);
          check(result.meta.changes,'Game ID conflict');
          report.updated++;
        }
      }
      report.games++;
    } catch (e) { report.errors.push(id + ': ' + e.message); }
  }
  for (const [id,g] of known) if (!games.has(id) && g.status==='SCHEDULED') report.errors.push(id + ': missing from schedules');
  // Reserve request capacity for the 26 schedule/roster reads and retry failures next run.
  // Rotate through backlogs so ten unresolved games cannot block newer finals.
  if (due.length > 10) due.push(...due.splice(0, (runId * 10) % due.length));
  report.queued = Math.max(0,due.length-10);
  for (const game of due.slice(0,10)) {
    try {
      await saveFinal(db,game,load,now.toISOString());
      report.finals++;
    } catch (e) { report.errors.push(game.id + ': ' + e.message); }
  }
}

export async function syncSpring(db, load=read, now=new Date()) {
  const key='PUHL:969992';
  const [,run] = await db.batch([
    db.prepare("UPDATE sync_runs SET status='abandoned', finished_at=CURRENT_TIMESTAMP WHERE season_key=? AND status='running' AND started_at<datetime('now','-30 minutes')").bind(key),
    db.prepare("INSERT INTO sync_runs(season_key,status) VALUES(?,'running') ON CONFLICT DO NOTHING RETURNING run_id").bind(key)
  ]);
  if (!run.results.length) return { busy:true };
  const report = {games:0,updated:0,registrations:0,finals:0,pending:[],errors:[]};
  try { await update(db,report,load,now,run.results[0].run_id); }
  catch (e) { report.errors.push(e.message); }
  await db.prepare('UPDATE sync_runs SET finished_at=CURRENT_TIMESTAMP,status=?,report=? WHERE run_id=?')
    .bind(report.errors.length?'incomplete':'ok',JSON.stringify(report),run.results[0].run_id).run();
  return report;
}

export default {
  async scheduled(event,env) {
    const report = await syncSpring(env.DB);
    console.log(report);
    if (report.errors?.length) throw new Error(report.errors.join('; '));
  }
};

async function saveFinal(db,{id,rows,old},load,stamp) {
  const sql = (q,...args) => db.prepare(q).bind(...args);
  const path = '/game/game_sheet/' + id;
  const sheet = parseScoreSheet(await load(path),id,origin+path);
  check(/^final(\/(ot|so))?$/i.test(sheet.status) && sheet.teams.length===2,'Final sheet not ready');
  const start = new Date(sheet.date+' '+sheet.time).toISOString();
  check(start.startsWith('2027-'),'Unexpected game date');
  const box = await load('/game/show/'+id+'?subseason='+sub);
  const ids = new Set([...box.matchAll(/roster_players\/(\d+)/g)].map(m=>m[1]));
  const stats = [];
  const used = new Set();
  for (const t of sheet.teams) {
    const team = rows.find(r=>r.team.label===t.name && r.side===t.side)?.team;
    check(team && Number.isInteger(t.score),'Invalid team or score');
    const roster = (await sql('SELECT * FROM roster_players WHERE team_season_id=?',team.ts).all()).results;
    for (const p of [...t.skaters,...t.goalies]) {
      const matches = roster.filter(r=>ids.has(r.se_player_id) && r.roster_name===p.name && r.jersey_number===p.number);
      check(matches.length===1,'Unresolved registration for '+team.label);
      p.sePlayerId=matches[0].se_player_id;
      used.add(p.sePlayerId);
    }
    stats.push({t,team,roster});
  }
  check(ids.size===used.size && (ids.size || box.includes('game_center') || box.includes('POWER PLAYS')),'Incomplete box score');
  const payload = JSON.stringify(sheet);
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
  const hash = Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  if (old?.status==='FINAL') {
    const prev = await sql('SELECT content_hash,payload FROM game_snapshots WHERE game_id=? ORDER BY snapshot_id DESC LIMIT 1',old.game_id).first();
    if (prev?.content_hash===hash) {
      await sql('UPDATE games SET last_synced_at=? WHERE game_id=?',stamp,old.game_id).run();
      return;
    }
    if (prev) for (const t of JSON.parse(prev.payload).teams) {
      const next = sheet.teams.find(x=>x.name===t.name);
      check(next && (!t.skaters.length || next.skaters.length) && (!t.goalies.length || next.goalies.length),'Incomplete correction');
    }
  }
  const ds=rows[0].team.ds;
  const batch=[sql(`INSERT INTO games(se_game_id,division_season_id,start_time,location,game_type,status,result_type,last_synced_at,finalized_at)
    VALUES(?,?,?,?,'regular','FINAL',?,?,?) ON CONFLICT(se_game_id) DO UPDATE SET status='FINAL',
    start_time=excluded.start_time,location=excluded.location,result_type=excluded.result_type,
    last_synced_at=excluded.last_synced_at,finalized_at=coalesce(games.finalized_at,excluded.finalized_at)
    WHERE games.division_season_id=excluded.division_season_id`,
    id,ds,start,sheet.location,sheet.status.split('/')[1]?.toUpperCase() ?? 'REG',stamp,stamp)];
  const gameId = '(SELECT game_id FROM games WHERE se_game_id=? AND division_season_id=?)';
  batch.push(sql(`INSERT INTO game_snapshots(game_id,source_url,payload,content_hash,fetched_at,parser_version)
    VALUES(${gameId},?,?,?,?,1)`,id,ds,sheet.sourceUrl,payload,hash,stamp));
  for (const {t,team,roster} of stats) {
    batch.push(sql(`INSERT INTO game_teams(game_id,division_season_id,team_season_id,side,score,shots,pp_goals,pp_opportunities,pim)
      VALUES(${gameId},?,?,?,?,?,?,?,?) ON CONFLICT(game_id,side) DO UPDATE SET
      score=excluded.score,shots=excluded.shots,pp_goals=excluded.pp_goals,pp_opportunities=excluded.pp_opportunities,
      pim=excluded.pim WHERE team_season_id=excluded.team_season_id`,id,ds,ds,team.ts,t.side,t.score,t.shotsOnGoal,
      t.powerPlay?.goals ?? null,t.powerPlay?.opportunities ?? null,t.penaltyMinutes));
    const gt = `(SELECT game_team_id FROM game_teams WHERE game_id=${gameId} AND team_season_id=?)`;
    for (const table of ['game_periods','game_skaters','game_goalies'])
      batch.push(sql(`DELETE FROM ${table} WHERE game_team_id=${gt}`,id,ds,team.ts));
    const insert = (table,...values)=>batch.push(sql(`INSERT INTO ${table} VALUES(${gt},${values.map(()=>'?').join(',')})`,id,ds,team.ts,...values));
    for (const key of new Set([...Object.keys(t.periods),...Object.keys(t.shotsOnGoalByPeriod)])) {
      insert('game_periods',key==='SO'?'SO':key.startsWith('OT')?'OT':'REG',Number(key.replace(/^(OT|SO)/,''))||1,
        t.periods[key] ?? null,t.shotsOnGoalByPeriod[key] ?? null);
    }
    const rid = p=>roster.find(r=>r.se_player_id===p.sePlayerId).roster_id;
    for (const p of t.skaters) insert('game_skaters',team.ts,rid(p),p.number,p.goals,p.assists,p.ppg,p.ppa,p.pim,p.gwg);
    for (const p of t.goalies) {
      const [m,s] = p.minutes?.split(':').map(Number) ?? [];
      insert('game_goalies',team.ts,rid(p),p.number,Number.isFinite(m*60+s)?m*60+s:null,p.shots,p.saves,p.decision);
    }
  }
  await db.batch(batch);
}
