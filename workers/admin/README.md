# PUHL admin

1. In Cloudflare Zero Trust, [connect Google](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/) under Integrations → Identity providers. Keep the Google client secret in Cloudflare only.
2. Under Access controls → Applications add a self-hosted application for the entire hostname `admin.portland.hockey`. Leave the path blank. Enable Google as the only login method and add an Allow policy with Include → Emails listing individual approved addresses. Avoid broad Allow or Bypass rules.
3. In this directory's wrangler.jsonc set ACCESS_TEAM to the team slug from https://TEAM.cloudflareaccess.com and ACCESS_AUD to the application's Audience (AUD) tag. These are identifiers, not credentials. Empty values return 503.
4. Check the production migration history against this repo before applying `npm run db:production`. Migration 0003 extends the relational tables and seeds Spring 2027 and Fall 2026 once. If a database already applied the experimental version of 0003, Wrangler will skip the replacement. Back it up and reconcile any edits before converting that database. Deploy the API and sync Workers with `npm run deploy:all`, publish the updated Jekyll site, then run `npm run deploy:admin` from the repo root using Node 22.24+.
5. In a private browser check that / and /api/seasons require login, an unlisted account is denied, and an approved account can save a draft and sign out.

## Local development

Run `npm run dev` and `npm run dev:admin` in separate terminals. Open http://127.0.0.1:5174. The development Worker supplies a local identity for the loopback proxy and only uses local D1. Never deploy _dev/worker.ts.

## League data

Apply migrations through `0007_league_catalog.sql` before deploying the updated admin Worker. It imports the PUHL logo, team aliases, short name and training calendar sources once. The public site continues to use its existing configuration.

- **League** edits the selected league's name and default logo path. The code and slug identify the league and stay fixed.
- **Teams** accepts an optional short name and multiple SportsEngine stats aliases. Press Enter or Add for each alias. Saving also includes the last typed alias. Matching ignores case, spaces and punctuation within a league.
- **Calendars** manages each league's training calendar sources. Set the rink name, HTTPS feed and website URLs, display order and enabled status. Disable a source to retain its settings.

The React app reads Vite configuration from `apps/admin/.env` and its mode-specific files. Keep `VITE_ADMIN_API_BASE` on the authenticated admin origin. In development Vite proxies that path to `VITE_API_BASE`. Production admin requests go directly to the same-origin Worker. The public API, stats and extra ice endpoints are separate from the admin API. Vite exposes these values to browsers, so keep secrets out of them.

## Teams & Divisions

Apply migration `0004_team_activity.sql` before deploying the updated Workers. Existing teams start active. Apply `0005_default_division.sql` to initialize team defaults from active season assignments. Select a league, then open Teams or Divisions to add or edit its records. Keys are generated from names and can only be changed before the first save. Use a local logo path such as `/assets/images/teams/eagles.png`. Renames apply across seasons. Lower division display orders appear first.

Deactivate a team to hide it from new assignments and copied divisions. Its existing registrations remain intact. Reactivate it from Teams to assign it again. Teams and divisions cannot be deleted. Team defaults prefill new seasons only. Override them in Seasons or copy another season’s assignments. A team without a default starts as Sitting out.

## Adding a season

Use New season. Enter the exact SportsEngine season name, a permanent key such as fall_2027, and the numeric subseason ID. For each division enter its standings ID. For each participating team enter both the SportsEngine team instance ID and the numeric calendar tag from https://wicadulthockey.sportngin.com/page/show/{tag}. Save a draft at any time after naming it. Verify the IDs before activation. Apply `0006_season_division_changes.sql` before deploying division editing. Published names, keys, subseasons and team IDs remain fixed. Move participating teams between divisions in Seasons and save. Recorded champions stay in their original division. Completed games keep their original division. Keep SportsEngine standings and schedules aligned with the new assignments.

Save & activate changes the public default on reload and switches subsequent syncs. Saving writes season, division, calendar tag and team registrations in one D1 transaction. Drafts remain private. The game sync consumes those registrations and the report sync populates standings and statistics. Start and end dates are optional and inclusive. Activation remains manual. A former season remains available and can be reactivated. No rebuild is required. The editor reads the league, teams, divisions and assignments from D1 on each load. Select a league, then choose New season to start blank or copy division assignments from any prior season. Enter fresh team IDs for assigned teams before saving. Set nonparticipants to Sitting out. The public site and scheduled sync still target PUHL. The original YAML seasons remain a static fallback for API outages and legacy import tools.

Run `npm run test:sync` for isolated D1 activation checks and `npm run test:admin` for simulated Access tests.
