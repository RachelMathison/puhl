// Integration checks for a seeded local database. No live sports data needed.
import assert from 'node:assert/strict';
import { getPlatformProxy } from 'wrangler';
import api from '../workers/api/index.ts';

import {liveCalendar} from '../workers/api/utils/live-calendar.ts';
const proxy = await getPlatformProxy({configPath:'_dev/wrangler.jsonc',persist:{path:'_dev/.wrangler/state/v3'},remoteBindings:false});
const origin = 'http://127.0.0.1:4000';
const outbound = [];
const saved = globalThis.fetch;
globalThis.fetch = input => {
  const url=new URL(String(input));
  if(url.origin==='https://wicadulthockey.sportngin.com' && url.pathname==='/ical_feed'){
    const tags=url.searchParams.get('tags');
    assert.match(tags,/^96970[0-9]{2},/);
    return new Response(['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:test','DTSTART:20270105T020000Z','SUMMARY:Away at Home','URL:https://wicadulthockey.sportngin.com/game/show/'+tags.split(',')[0],'END:VEVENT','END:VCALENDAR'].join('\r\n'));
  }
  outbound.push(String(input));
  throw new Error('Unexpected outbound request');
};

async function call(path,status=200,method='GET') {
  const request = new Request('http://localhost/'+path,{headers:{Origin:origin},method});
  const response = await api.fetch(request,proxy.env);
  assert.equal(response.status,status,path);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);
  return response;
}
const json = async path => (await call(path)).json();

try {
  const final={id:'9697081',start:'2026-12-01T02:00:00Z',updated:null,location:'Rink',away:'Final Away',home:'Final Home'};
  const merged=await (await liveCalendar('9697081,9697082',[final])).text();
  assert.equal(merged.split('BEGIN:VEVENT').length-1,1);
  assert.match(merged,/SUMMARY:Final Away at Final Home/);
  const teams = await json('seasons');
  const roster = await json('teams/10707416/roster?subseason=969992');
  assert(Array.isArray(roster.players));
  const historical = await json('teams/10598437/roster?subseason=964738');
  assert(historical.players.length > 0);
  assert(historical.players.every(p => p.name && p.sePlayerId));
  await call('teams/10707416/roster?subseason=964738',404);
  await call('teams/10707416/roster',400);
  for (const sub of ['964738','969992']) {
    const rows = teams.filter(t=>t.subseason===sub);
    assert.equal(rows.length,sub==='964738'?12:13);
    const games = new Set();
    for (const tag of new Set(rows.map(t=>t.tag))) {
      const standings = await json('standings-worker/?team='+tag+'&subseason='+sub);
      assert.equal(standings.length,rows.filter(t=>t.tag===tag).length);
      const feed = await call('schedule-worker/?tags='+tag);
      if(sub==='969992')assert.equal(feed.headers.get('cache-control'),'no-store');
      assert.match(feed.headers.get('content-type'),/^text\/calendar/);
      const events = (await feed.text()).split('BEGIN:VEVENT').slice(1);
      assert(events.length);
      for (const event of events) {
        const id=event.match(/game\/show\/(\d+)/)[1];
        assert(!games.has(id));
        games.add(id);
        assert.match(event,/DTSTART:\d{8}T\d{6}Z/);
        assert.match(event,/SUMMARY:.+ at .+/);
      }
    }
    const stats = await json('puhl-stats-teams/?subseason='+sub);
    assert.equal(stats.teams.length,rows.length);
    assert.deepEqual(stats.errors,[]);
    const players = await json('puhl-stats-players/?subseason='+sub);
    assert.deepEqual(players.errors,[]);
    assert(Array.isArray(players.skaters) && Array.isArray(players.goalies));
    if (sub==='964738') {
      assert.equal(games.size,89);
      assert.equal(players.skaters.length,193);
      assert.equal(players.goalies.length,13);
      assert(players.skaters.every(p=>p.position==='skater'));
      assert(players.goalies.every(p=>p.position==='goalie'));
      const scoringGoalie = players.goalies.find(p=>p.sePlayerId==='79196948');
      assert.deepEqual([scoringGoalie.gp,scoringGoalie.g,scoringGoalie.a,scoringGoalie.pts],[11,0,1,1]);
      assert.equal(players.skaters.filter(p=>p.captainRole==='C').length,8);
      const lines = [...players.skaters,...players.goalies];
      assert(lines.every(row=>row.playerId && row.careerId && row.sePlayerId));
      const registered = new Set(lines.map(row=>row.playerId));
      assert.equal(registered.size,206);
      const playoffs = await json('puhl-stats-players/?subseason=966525');
      const postseason = [...playoffs.skaters,...playoffs.goalies];
      assert(postseason.length && postseason.every(row=>registered.has(row.playerId)));
      for (const id of games) {
        const sheet = await json('score-sheet/?id='+id);
        assert.equal(sheet.gameId,id);
        assert.equal(sheet.teams.length,2);
      }
    }
    console.log(sub,rows.length,'teams,',games.size,'games,',players.skaters.length,'skaters');
  }
  const single = await json('puhl-stats-teams/?subseason=964738&team_ids=10598437,10598437');
  assert.deepEqual(single.teams.map(t=>t.name),['Bushtits']);
  await call('schedule-worker/?tags=9565189,9565371,9565372,9565373,9565374');
  await call('puhl-stats-players/?subseason=964738&team_ids=10707408',404);
  await call('standings-worker/?team=9565189&subseason=969992',404);
  await call('score-sheet/?id=1',404);
  await call('score-sheet/?id=abc',400);
  const head = await call('score-sheet/45762859',200,'HEAD');
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('cache-control'), 'public, max-age=60');
  const invalid = await call('unknown',404);
  assert.equal(invalid.headers.get('cache-control'), 'no-store');
  const legacy = await api.fetch(new Request('https://score-sheet.portland.hockey/?id=45762859'),proxy.env);
  assert.equal((await legacy.json()).gameId,'45762859');
  assert.equal(legacy.headers.get('access-control-allow-origin'),null);
  await call('seasons',405,'POST');
  await call('seasons',204,'OPTIONS');
  assert.deepEqual(outbound,[]);
  console.log('Offline API checks passed');
} finally {
  globalThis.fetch = saved;
  await proxy.dispose();
}
