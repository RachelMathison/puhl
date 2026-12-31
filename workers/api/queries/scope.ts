export const scope = `FROM division_seasons ds
  JOIN divisions d USING(division_id) JOIN seasons s USING(season_id)
  JOIN leagues l ON l.league_id=ds.league_id AND s.status <> 'draft'`;
