# Local development

From the repository root, install dependencies with `npm ci` and `bundle install`.
Use `bundle exec jekyll serve` to preview the site at http://localhost:4000
against https://api.portland.hockey. This preview needs no local Worker.
The extra ice feed stays separate. Static builds keep the original public URLs.

For local D1 development, run these commands in separate terminals.

1. `npm run dev` applies pending migrations to local D1 and serves the
   read API at http://127.0.0.1:8787.
2. `npm run site:local` serves http://127.0.0.1:4001 and rewrites only
   generated files in `_site-dev`. A regular Jekyll build uses production URLs.

Stop each with Ctrl+C. Restart the Worker after adding migrations.
Local database state persists under `_dev/.wrangler`. The placeholder database
ID is local only. Do not deploy this configuration.

## Production

The read API runs at https://api.portland.hockey/seasons. The existing
website still uses its original domains. Both Workers bind to D1 `hockey`.
The private `hockey-sync` Worker runs at 02:00 and 14:00 UTC for games and
rosters, then at 02:30 and 14:30 UTC for reports. No local watcher is needed
for production. Check Worker logs for report failures and `sync_runs` in D1
for game and roster results.

Run commands from the repository root. `npm test` expects seeded local D1.
Use `npm run db:production` for reviewed pending migrations. Deploy with
`npm run deploy:api`, `npm run deploy:sync` or `npm run deploy:all`.
These run the checks before publishing. Use `npm run logs:api` and
`npm run logs:sync` for live logs. Redeploy both when changing active seasons.

## Read API

`workers/api/index.ts` registers the Hono routes. The local Worker in
`_dev/worker.ts` adds the health check and scheduled jobs. Requests to
`/schedule-worker/` and the root of `schedule-worker.portland.hockey`
use the same handler. The same convention applies to the other legacy hosts.

- `http.ts` handles allowed methods, CORS and caching.
- `routes/` validates inputs and builds responses.
- `queries/` contains D1 queries and bindings.
- `utils/` formats calendar events and combines player and goalie lines.

Run `npm run typecheck` and `npm run test:api` after API changes. The
integration tests use the seeded local D1 database with outbound fetch disabled.

## Database baseline

`workers/migrations/0001_initial.sql` creates the full schema and seeds PUHL
and its three divisions. It requires an empty database. Subsequent migrations
start at `0002`. Use Wrangler migrations so D1 records the baseline once.

The local binding now uses a fresh placeholder ID ending in 002. An older
local database ending in 001 remains separate. Reimporting sports data on
another machine will not recreate manual player links or exclusions.

Production has migrations 0001 and 0002 and the initial Fall 2026 and
Spring 2027 data. Leave applied migrations unchanged. Migration 0003 adds league-scoped teams, per-team calendar tags and team_roster. Back up D1 before the upgrade. Test on a copy first, then coordinate deployment of the Workers with the roster rename.

Check http://127.0.0.1:8787/health for the three seeded divisions.

## D1 read API

Run `npm run db:local`, `npm run import:season -- fall_2026` and
`npm run sync:current` to populate local D1. The API tests use a mock live feed.

Use `/seasons` to find team IDs, division tags and subseasons. Example paths:

- `/schedule-worker/?tags=9697081` returns the Spring Competitive iCalendar feed.
  Existing multi-tag URLs use their first tag as the division.
- `/score-sheet/?id=45762859` returns the latest imported scoresheet.
- `/standings-worker/?team=9565189&subseason=964738` returns Fall Competitive standings.
- `/puhl-stats-players/?subseason=964738` and `/puhl-stats-teams/?subseason=964738`
  accept an optional comma-separated `team_ids` filter.

The active schedule combines finalized D1 games with a fresh SportsEngine
calendar on every request. Game IDs prevent duplicates. Unscored games stay
visible until a final is imported if still present on the feed. The API returns
502 when the feed fails. Historical schedules and all statistical reads use D1.
Migration 0002 removes the original unscored PUHL schedule placeholders.

## Current season

Use the [season editor](../workers/admin/README.md) to save and activate seasons in D1. The team catalog still comes from `_data/league_structure.yml`.

Use `npm run sync:current` once or `npm run sync:watch` for 02:00 and 14:00 UTC.
The watcher also refreshes current reports after each run. The Worker uses
a separate report trigger 30 minutes later. Only the configured current season
is scheduled. No cloud schedule is deployed. The game job checks both team
schedules and each roster, imports up to ten past finals per run, and checks
for corrections after one and seven days. Inspect `sync_runs` for errors.

## Historical seasons

Add a non-draft season with a name, subseason ID, division tags and team IDs.
Supply `playoff_subseason` if applicable. Optional archive counts validate
the download. Run `npm run import:season -- fall_2026` with the desired
non-active key. This local-only import includes official reports. Add
`--offline` to reuse cached HTML without refreshing reports. Repeat imports
preserve player links and skip unchanged games. Changed snapshots stop for review.
Use `npm run sync:reports -- fall_2026` to refresh only that season's reports.

### Fall 2026 exceptions

The first 12 Novice games have team results only. The printable sheets lack
individual PPG and PPA. The September 27 Shags–Hooters final (45762874) is
included in the archive. Skater GP, goals, assists and PIM and goalie GP,
shots and saves match the regular-season totals when that game is omitted
from the comparison. The reason is unconfirmed.
