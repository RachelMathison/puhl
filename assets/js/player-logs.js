window.showPlayerLogs = function ({ rows, seasons, archives = {}, key, requested, sortable }) {
  const section = document.querySelector('.player-logs');
  const season = section.querySelector('#log-season');
  const division = section.querySelector('#log-division');
  const phase = section.querySelector('#log-phase');
  const status = section.querySelector('[role="status"]');
  const tables = section.querySelector('.player-log-tables');
  const ids = [...new Set(rows.map(row => row.id))];
  const loaded = new Map();
  let records = [];
  let warning = '';
  let revision = 0;

  function options(select, pairs) {
    select.replaceChildren(...Array.from(new Map(pairs), ([id, label]) => new Option(label, id)));
  }

  function seasonRows() {
    return rows.filter(row => row.id === season.value && row.teamKey);
  }

  function gameRows(event, sheet, games, roster) {
    const result = [];
    const { leagueKey, start, gameId } = event;
    const configs = seasons[roster[0].id].divisions[leagueKey].teams;
    const [first, second] = sheet.teams;
    if (!first || !second) throw new Error('Missing game sheet');
    if (!/final|completed/i.test(sheet.status || '')) return result;
    for (const side of [first, second]) {
      const config = window.puhlTeams.find(configs, side.name);
      const playerTeam = roster.find(row => row.divisionKey === leagueKey && row.teamId === config?.id && row.phase === event.phase);
      if (!playerTeam) continue;
      const opponent = side === first ? second : first;
      const other = window.puhlTeams.find(configs, opponent.name);
      const matchup = config.abbreviation + (side.side === 'away' ? ' @ ' : ' vs ') +
        (other?.abbreviation || opponent.name);
      const score = side.score == null || opponent.score == null ? '' :
        (side.score > opponent.score ? 'W' : side.score < opponent.score ? 'L' : 'T') +
        ' ' + side.score + '–' + opponent.score;
      const matches = player => playerTeam.sePlayerId && player.sePlayerId
        ? player.sePlayerId === playerTeam.sePlayerId
        : key(player.name) === key(playerTeam.name);
      const skater = side.skaters?.find(matches);
      const goalie = side.goalies?.find(matches);
      if (!skater && !goalie) continue;
      const { goals, assists, pim, gwg } = skater || {};
      const { minutes, shots, saves, decision } = goalie || {};
      const inNet = goalie || playerTeam.group === 'goalies';
      const stats = inNet
        ? { DEC: decision, SA: shots, SV: saves, GA: shots != null && saves != null ? shots - saves : null,
            'SV%': shots > 0 && saves != null ? (saves / shots).toFixed(3).replace(/^0/, '') : null,
            G: goals, A: assists, PIM: pim, TOI: minutes }
        : { G: goals, A: assists, P: goals + assists, PIM: pim, GWG: gwg };
      result.push({
        group: inNet ? 'goalies' : 'skaters', start, matchup, score, stats,
        href: games.gameDetailHref(event.gameId, games.getLocalDateKey(start), event),
        division: playerTeam.division, leagueKey, phase: event.phase
      });
    }
    return result;
  }

  async function load(roster) {
    if (!roster.length) return { games: [], warning: 'Team information is unavailable for this season.' };
    const { divisions, subseason, playoffSubseason } = seasons[roster[0].id];
    const games = window.createLeagueGames({ divisions, seasonKey: roster[0].id });
    const pending = new Map();
    let incomplete = false;
    const archive = archives[subseason];
    if (archive) {
      for (const [date, gameId, away, home, type] of archive) {
        if (type === 'team-only') continue;
        const gamePhase = type || 'regular';
        const row = roster.find(player => player.phase === gamePhase && [away, home].includes(player.teamId));
        if (row) pending.set(gameId, { gameId, phase: gamePhase, leagueKey: row.divisionKey, start: new Date(date + 'T12:00:00-08:00') });
      }
    } else {
      const leagues = [...new Set(roster.map(row => row.divisionKey))];
      const schedules = await Promise.allSettled(leagues.map(games.fetchDivisionEvents));
      incomplete = schedules.some(s => s.status === 'rejected');
      for (const event of schedules.flatMap(s => s.value || [])) {
        if (event.start > new Date()) continue;
        if (event.subseason && ![subseason, playoffSubseason].includes(event.subseason)) continue;
        const gamePhase = playoffSubseason && event.subseason === playoffSubseason ? 'playoffs' : 'regular';
        const match = games.getMatchupDetails(event.title, event.leagueKey);
        if (!roster.some(row => row.phase === gamePhase && row.divisionKey === event.leagueKey &&
            [match.team1Name, match.team2Name].includes(row.teamName))) continue;
        if (event.gameId) pending.set(event.gameId, { ...event, phase: gamePhase });
        else incomplete = true;
      }
    }
    const events = [...pending.values()].sort((a, b) => b.start - a.start);
    const results = [];
    // Limit simultaneous requests to the scoresheet worker.
    async function next() {
      while (events.length) {
        const event = events.shift();
        try {
          const sheet = await games.fetchGameSheet(event.gameId);
          results.push(...gameRows(event, sheet, games, roster));
        } catch {
          incomplete = true;
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, next));
    results.sort((a, b) => b.start - a.start);
    return { games: results, warning: incomplete ? 'Some schedules or game sheets could not be loaded.' : '' };
  }

  function gameTable(lines, title) {
    const wrapper = document.createElement('div');
    wrapper.className = 'career-table';
    wrapper.tabIndex = 0;
    const table = document.createElement('table');
    table.setAttribute('aria-label', title + ' game log');
    const header = table.createTHead().insertRow();
    const body = table.createTBody();
    const fields = Object.keys(lines[0].stats).filter(field => lines.some(line => line.stats[field] != null));
    for (const label of ['Date', 'Matchup', 'Division', ...fields]) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      header.append(th);
    }
    const entries = lines.map(line => {
      const tr = body.insertRow();
      tr.insertCell().textContent = line.start.toLocaleDateString('en-US', {
        timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric'
      });
      const link = document.createElement('a');
      link.href = line.href;
      link.textContent = line.matchup;
      const score = document.createElement('small');
      score.textContent = [line.score, line.phase === 'playoffs' ? 'Playoffs' : ''].filter(Boolean).join(' · ');
      tr.insertCell().append(link, score);
      tr.insertCell().textContent = line.division;
      const values = [line.start.getTime(), line.matchup, line.division];
      for (const field of fields) {
        const value = line.stats[field] ?? '—';
        tr.insertCell().textContent = value;
        if (field === 'TOI' && String(value).includes(':')) {
          const [min, sec] = value.split(':').map(Number);
          values.push(min * 60 + sec);
        } else values.push(field === 'SV%' && value !== '—' ? Number(value) : value);
      }
      return { tr, values };
    });
    sortable(header.cells, body, entries, false);
    wrapper.append(table);
    return wrapper;
  }

  function display() {
    const matchesPhase = row => !phase.value || row.phase === phase.value;
    const filtered = records.filter(row => matchesPhase(row) && (!division.value || row.leagueKey === division.value));
    tables.replaceChildren();
    const expected = seasonRows().filter(row => matchesPhase(row) && (!division.value || row.divisionKey === division.value))
      .reduce((sum, row) => sum + Number(row.gp), 0);
    const mismatch = Number.isFinite(expected) && expected !== filtered.length
      ? `Showing ${filtered.length} game records. Season stats report ${expected} games played.` : '';
    status.textContent = [warning, mismatch].filter(Boolean).join(' ') ||
      (filtered.length ? '' : 'No completed games found for this selection.');
    status.hidden = !status.textContent;
    const groups = new Set(filtered.map(row => row.group));
    for (const group of ['skaters', 'goalies']) {
      if (!groups.has(group)) continue;
      const title = group === 'skaters' ? 'Skating' : 'Goaltending';
      if (groups.size > 1) {
        const heading = document.createElement('h3');
        heading.textContent = title;
        tables.append(heading);
      }
      tables.append(gameTable(filtered.filter(row => row.group === group), title));
    }
  }

  async function selectSeason() {
    const request = ++revision;
    const id = season.value;
    const roster = seasonRows();
    options(division, [['', 'All divisions'], ...roster.map(row => [row.divisionKey, row.division])]);
    records = [];
    division.disabled = phase.disabled = true;
    tables.replaceChildren();
    status.hidden = false;
    status.textContent = 'Loading game sheets…';
    if (!loaded.has(id)) loaded.set(id, load(roster));
    const data = await loaded.get(id);
    if (data.warning) loaded.delete(id);
    if (revision !== request) return;
    division.disabled = phase.disabled = false;
    records = data.games;
    warning = data.warning;
    display();
  }

  options(season, ids.map(id => [id, seasons[id].name]));
  season.value = rows.find(row => Number(row.gp) > 0)?.id || ids[0];
  season.addEventListener('change', selectSeason);
  division.addEventListener('change', display);
  phase.addEventListener('change', display);
  section.hidden = false;
  selectSeason();
};
