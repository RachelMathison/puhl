// Integration checks for a seeded local database. No live sports data needed.
import assert from 'node:assert/strict';
import { getPlatformProxy } from 'wrangler';
import api from '../workers/read-api.js';

const proxy = await getPlatformProxy({configPath:'_dev/wrangler.jsonc',persist:{path:'_dev/.wrangler/state/v3'},remoteBindings:false});
const origin = 'http://127.0.0.1:4000';
const outbound = [];
const saved = globalThis.fetch;
globalThis.fetch = input => {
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
  const teams = await json('seasons');
  for (const sub of ['964738','969992']) {
    const rows = teams.filter(t=>t.subseason===sub);
    assert.equal(rows.length,sub==='964738'?12:13);
    const games = new Set();
    for (const tag of new Set(rows.map(t=>t.tag))) {
      const standings = await json('standings-worker/?team='+tag+'&subseason='+sub);
      assert.equal(standings.length,rows.filter(t=>t.tag===tag).length);
      const feed = await call('schedule-worker/?tags='+tag);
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
      assert.equal(players.skaters.length,194);
      assert.equal(players.goalies.length,13);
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
  await call('score-sheet/45762859',200,'HEAD');
  await call('seasons',405,'POST');
  await call('seasons',204,'OPTIONS');
  assert.deepEqual(outbound,[]);
  console.log('Offline API checks passed');
} finally {
  globalThis.fetch = saved;
  await proxy.dispose();
}
