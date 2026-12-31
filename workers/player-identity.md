# Linking players in D1

The initial schema gives each new registration a permanent player_id.
The player_identities view groups registrations by full roster name within a league,
ignoring ASCII case, extra spaces and trailing (G), (C) or (A) labels.
Across leagues, reuse a verified player_id or link confirmed matches explicitly.
Middle initials and spelling differences still require a manual link. A repeat
import updates the existing row by (team_season_id, se_player_id). Manual links
live in player_links and never change the original registrations or stat lines.

Each registration stores its own position (skater or goalie) and captain_role
(C, A or NULL). Keep roster_name as supplied by SportsEngine. A goalie's
scoring line contributes goals, assists and penalties to the goalie record.
Use the goalie line for games played, even when a game has both stat lines.

Use the D1 console for the database you intend to edit. Local and production
IDs can differ. Look up the IDs there before linking.

If two people share a name, exclude the affected player ID from automatic
matching. Explicit links still work for excluded IDs. For example, use
`INSERT INTO player_name_exclusions (player_id) VALUES (83);` to separate
ID 83 and `DELETE FROM player_name_exclusions WHERE player_id = 83;` to
restore automatic matching.

```sql
SELECT r.player_id, i.career_id, r.roster_name, r.jersey_number,
       l.code AS league, s.name AS season, d.name AS division,
       t.name AS team, r.se_player_id, r.profile_url
FROM team_roster r
JOIN player_identities i USING (player_id)
JOIN team_seasons USING (team_season_id)
JOIN teams t USING (team_id)
JOIN division_seasons USING (division_season_id)
JOIN leagues l USING (league_id)
JOIN divisions d USING (division_id)
JOIN seasons s USING (season_id)
WHERE r.roster_name LIKE '%Smith%'
ORDER BY i.career_id, r.player_id;
```

After confirming two registrations are the same person, substitute their
player IDs for the example values. Either order works.

```sql
INSERT INTO player_links (player_id, other_player_id) VALUES (42, 83);
```

Links are transitive. Linking 42 to 83 and 83 to 115 joins all three.
The player_identities view resolves each player_id to the smallest ID in its
group as career_id. Group career stats by career_id. Use the permanent player_id
in URLs since career_id may change when a group is linked or split.

To undo a link in either direction, remove just that pair.

```sql
DELETE FROM player_links
WHERE (player_id = 42 AND other_player_id = 83)
   OR (player_id = 83 AND other_player_id = 42);
```

Run the lookup again to verify the result. Players stay linked if another
path still connects them. Refresh the profile after the API's 60-second cache
expires. No reimport is required.
