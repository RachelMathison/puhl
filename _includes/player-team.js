  function normalizeTeamIdentifier(value) {
    return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function getPlayerTeamIdentifiers(player) {
    const values = [
      player.teamName, player.team_name, player.team, player.Team,
      player.teamId, player.team_id, player.franchise, player.franchiseName,
      player.teamAbbreviation
    ];
    const identifiers = [];

    values.forEach(value => {
      if (value && typeof value === 'object') {
        identifiers.push(value.name, value.fullName, value.teamName, value.id, value.abbreviation, value.code);
      } else {
        identifiers.push(value);
      }
    });

    return [...new Set(identifiers.map(normalizeTeamIdentifier).filter(Boolean))];
  }

  function matchPlayerTeam(player, divisions) {
    const teamValues = getPlayerTeamIdentifiers(player);
    if (!teamValues.length) return player;

    for (const [divisionKey, division] of Object.entries(divisions)) {
      const team = (division.teams || []).find(candidate => {
        const name = normalizeTeamIdentifier(candidate.name);
        const id = normalizeTeamIdentifier(candidate.id);
        const aliases = (candidate.statsAliases || []).map(normalizeTeamIdentifier);
        return teamValues.some(value => value === normalizeTeamIdentifier(candidate.statsTeamId) ||
          value === normalizeTeamIdentifier(candidate.abbreviation) || value === name || value === id || aliases.includes(value) ||
          (value.length >= 5 && (value.includes(id) || name.includes(value))));
      });
      if (team) {
        return {
          ...player,
          teamName: team.name,
          teamAbbreviation: team.abbreviation,
          shortName: team.shortName,
          teamId: team.id,
          teamKey: `${divisionKey}:${team.id}`,
          divisionKey,
          division: division.name,
          imagePath: team.imagePath || window.defaultTeamLogo
        };
      }
    }

    return player;
  }
