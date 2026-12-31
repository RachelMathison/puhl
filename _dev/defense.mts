type Side = {
  team: number;
  opponent: number;
  name: string;
  division: string;
  sf: number;
  sa: number;
  lineup: string;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export async function defensiveGames(db: D1Database, sub: string) {
  return (
    await db
      .prepare(
        `SELECT a.team_season_id team, b.team_season_id opponent, t.name, d.name division,
 a.shots sf,b.shots sa, (SELECT json_group_array(DISTINCT pi.career_id)
 FROM game_skaters sk JOIN team_roster rp USING(roster_id)
 JOIN player_identities pi USING(player_id) WHERE sk.game_team_id=a.game_team_id
 AND rp.position='skater') lineup
 FROM games g JOIN game_teams a USING(game_id)
 JOIN game_teams b ON b.game_id=g.game_id AND b.side<>a.side
 JOIN division_seasons ds ON ds.division_season_id=g.division_season_id
 JOIN divisions d USING(division_id) JOIN seasons s USING(season_id)
 JOIN leagues l ON l.league_id=ds.league_id
 JOIN team_seasons ts ON ts.team_season_id=a.team_season_id JOIN teams t USING(team_id)
 WHERE l.code='PUHL' AND s.se_subseason_id=? AND g.status='FINAL'
 AND g.game_type='regular' AND a.shots IS NOT NULL AND b.shots IS NOT NULL`,
      )
      .bind(sub)
      .all<Side>()
  ).results;
}

export function defense(rows: Side[]) {
  const games = rows.map((row) => {
    const other = rows.filter((r) => r !== row && r.opponent === row.opponent);
    return {
      ...row,
      ids: new Set<number>(JSON.parse(row.lineup)),
      adj: other.length ? mean(other.map((r) => r.sa)) - row.sa : 0,
    };
  });
  const share = (list: typeof games) => {
    const total = list.reduce((n, g) => n + g.sf + g.sa, 0);
    return total ? list.reduce((n, g) => n + g.sf, 0) / total : null;
  };
  const clubs = [...new Set(games.map((g) => g.team))]
    .map((id) => {
      const all = games.filter((g) => g.team === id);
      return {
        name: all[0].name,
        gp: all.length,
        sf: mean(all.map((g) => g.sf)),
        sa: mean(all.map((g) => g.sa)),
        share: share(all),
        adj: mean(all.map((g) => g.adj)),
      };
    })
    .sort((a, b) => b.adj - a.adj);
  const player = (career: number) => {
    const present = games.filter((g) => g.ids.has(career));
    if (!present.length) return null;
    let weight = 0,
      weighted = 0;
    const missed: typeof games = [];
    for (const id of new Set(present.map((g) => g.team))) {
      const on = present.filter((g) => g.team === id);
      const off = games.filter(
        (g) => g.team === id && g.ids.size && !g.ids.has(career),
      );
      if (!off.length) continue;
      missed.push(...off);
      // Compare within a former club so a strong team isn't credited to every skater.
      const w = (on.length * off.length) / (on.length + off.length);
      weight += w;
      weighted +=
        w * (mean(on.map((g) => g.adj)) - mean(off.map((g) => g.adj)));
    }
    return {
      gp: present.length,
      missed: missed.length,
      sa: mean(present.map((g) => g.sa)),
      away: missed.length ? mean(missed.map((g) => g.sa)) : null,
      share: share(present),
      adj: mean(present.map((g) => g.adj)),
      contrast: weight ? weighted / weight : null,
      estimate: weighted / (weight + 5),
      confidence: weight >= 2.5 ? "Moderate" : weight ? "Low" : "No split",
    };
  };
  return { clubs, player, baseline: mean(games.map((g) => g.sa)) };
}
