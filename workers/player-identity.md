# Linking draft rosters in D1

For a new database, apply the SQL files in `migrations/` in numeric order.
Use the D1 console for edits.
Each roster entry starts with a NULL player_id. Only a reviewed link contributes
to career totals. Keep the original roster name and number for season displays.

Find unlinked entries and look up possible career identities separately.

```sql
SELECT roster_id, l.code AS league, s.name AS season, d.name AS division, t.name AS team, se_player_id,
       roster_name, jersey_number, profile_url
FROM roster_players
JOIN team_seasons USING (team_season_id)
JOIN teams t USING (team_id)
JOIN division_seasons USING (division_season_id)
JOIN leagues l USING (league_id)
JOIN divisions d USING (division_id)
JOIN seasons s USING (season_id)
WHERE player_id IS NULL ORDER BY roster_name;

SELECT p.player_id, p.display_name, r.*
FROM players p LEFT JOIN roster_players r ON r.player_id = p.player_id
WHERE p.display_name LIKE '%Smith%' OR r.roster_name LIKE '%Smith%';
```

Only create a person if they have no existing identity.

```sql
INSERT INTO players (display_name) VALUES ('Alex Smith') RETURNING player_id;
```

Replace the example IDs below. After confirming that roster entries 15 and 83
are Alex Smith and Alex J. Smith for the same person, link both to player 42.
Check the returned rows. Already linked entries are skipped.

```sql
UPDATE roster_players SET player_id = 42
WHERE roster_id IN (15, 83) AND player_id IS NULL
RETURNING *;
```

Undo a mistaken link before reassigning it.

```sql
UPDATE roster_players SET player_id = NULL
WHERE roster_id = 83 AND player_id = 42 RETURNING *;
```

## Import rules

Resolve the league by code (e.g. PUHL), then the season, division and team
to team_season_id. Scope league reports by league_id. Players are shared
across leagues, so link verified registrations to the same player_id.
Use (team_season_id, se_player_id) for roster upserts.
Update only source fields on conflict. Never replace the row or overwrite
player_id. The stats Worker currently captures an optional profile URL.
Verify the player ID format before extracting it. If the ID is missing,
hold the record for review. NULL IDs allow manual entries but cannot
deduplicate repeated imports. Never infer identity from names or numbers.

Store roster_id on game stat lines and join through roster_players for
career totals. Preserve the actual game jersey number on the stat line
if it differs from the roster. Keep unresolved lines available for review.
