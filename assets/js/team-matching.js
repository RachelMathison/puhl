// SportsEngine labels can differ between standings, scoresheets and iCal.
window.puhlTeams = (() => {
  const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const identifiers = team => [team.id, ...(team.statsAliases || []), team.name].filter(Boolean);

  function find(teams, value) {
    const key = normalize(value);
    if (!key) return;
    return teams.find(team => identifiers(team).some(label => normalize(label) === key)) ||
      teams.find(team => identifiers(team).some(label => {
        const alias = normalize(label);
        return alias.length >= 5 && key.includes(alias);
      }));
  }

  function matchedTeams(title, teams) {
    const words = value => String(value || '').toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
    const text = ' ' + words(title) + ' ';
    // Keep one position per team even if both a nickname and full name match.
    return teams.map(team => {
      const positions = identifiers(team).map(words).filter(Boolean)
        .map(label => text.indexOf(' ' + label + ' ')).filter(index => index >= 0);
      return { team, index: Math.min(...positions) };
    }).filter(match => Number.isFinite(match.index))
      .sort((a, b) => a.index - b.index).slice(0, 2).map(match => match.team);
  }

  function matchup(title, divisions, key, fallback) {
    const teams = key ? divisions[key]?.teams || [] : Object.values(divisions).flatMap(d => d.teams);
    const [away, home] = matchedTeams(title, teams);
    return {
      selfLogo: away?.imagePath ? window.siteAssetUrl(away.imagePath) : fallback,
      oppLogo: home?.imagePath ? window.siteAssetUrl(home.imagePath) : fallback,
      team1Name: away?.name || null, team2Name: home?.name || null
    };
  }

  // Read legacy selections saved as display names, then persist stable IDs.
  function restore(divisions, saved, active) {
    const teams = Object.values(divisions).flatMap(d => d.teams);
    for (const value of JSON.parse(saved)) {
      const team = find(teams, value);
      if (team) active.add(team.name);
    }
  }

  function serialize(divisions, active) {
    return JSON.stringify(Object.values(divisions).flatMap(d =>
      d.teams.filter(team => active.has(team.name)).map(team => team.id)));
  }

  return { find, matchedTeams, matchup, restore, serialize };
})();
