# Local development

From the repository root, install dependencies with `npm ci` and `bundle install`.
Run these commands in separate terminals and leave both open.

1. `npm run dev` applies pending migrations to local D1 and serves the
   read API at http://127.0.0.1:8787.
2. `npm run site:local` serves http://127.0.0.1:4000 and rewrites only
   generated files in `_site-dev`. A regular Jekyll build uses production URLs.

Stop each with Ctrl+C. Restart the Worker after adding migrations.
Local database state persists under `_dev/.wrangler`. The placeholder database
ID is local only. Do not deploy this configuration.

Check http://127.0.0.1:8787/health for the three seeded divisions.

## D1 read API

To populate an empty local database, run `npm run db:local`, `npm run import:fall`,
`npm run sync:spring` and `npm run sync:reports` in order. The last command
refreshes both seasons' official reports. Use `npm run test:api` to check
the seeded database with outbound fetch disabled.

Use `/seasons` to find team IDs, division tags and subseasons. Example paths:

- `/schedule-worker/?tags=9697081` returns the Spring Competitive iCalendar feed.
  Existing multi-tag URLs use their first tag as the division.
- `/score-sheet/?id=45762859` returns the latest imported scoresheet.
- `/standings-worker/?team=9565189&subseason=964738` returns Fall Competitive standings.
- `/puhl-stats-players/?subseason=964738` and `/puhl-stats-teams/?subseason=964738`
  accept an optional comma-separated `team_ids` filter.

Schedules use the game tables. Scoresheets use snapshots. Official standings
and regular-season stats are stored separately because SportsEngine's totals
can differ from game logs. No read handler contacts SportsEngine. Missing
reports return errors instead of triggering external requests.

## Spring 2027 regular season

Run `npm run db:local` first. Use `npm run sync:spring` once or leave
`npm run sync:watch` running in its own terminal. The watcher runs immediately
and at 02:00 and 14:00 UTC (6 am/pm PST, 7 am/pm PDT). Stop with Ctrl+C.
It needs this computer awake and online. Wrangler dev alone does not run timers.
The local /cdn-cgi/handler/scheduled endpoint triggers the game and roster import.
The second cron (`30 2,14 * * *`) refreshes Spring reports. The Node watcher
refreshes those reports immediately after each game and roster import.
No cloud schedule is deployed.

The Worker reads the 13 Spring teams for subseason 969992. It compares both
schedules, checks each roster, and processes up to ten completed games per run.
It checks finals again after one and seven days. Missing games, mismatched
teams and unresolved stat lines require review and are retried. Missing
registrations are never removed and manual player links are preserved.
Use `SELECT * FROM sync_runs ORDER BY run_id DESC LIMIT 5` to inspect results.
The public website still reads its existing API configuration. The local site
uses the D1 routes with Fall selected. Extra ice and training feeds are separate.

## Fall 2026 archive

Run `npm run db:local` and then `npm run import:fall` from the repository root.
This local-only backfill uses SportsEngine regular season 964738 and playoffs
966525. It caches public HTML under `_dev/.wrangler/fall`. Repeat runs reuse
the cache, preserve manual player links, and skip unchanged games. A changed
snapshot stops the import for review. This is not a scheduled refresh.

The first 12 Novice games have team results only. The printable sheets lack
individual PPG and PPA. The September 27 Shags–Hooters final (45762874) is
included in the archive. Skater GP, goals, assists and PIM and goalie GP,
shots and saves match the regular-season totals when that game is omitted
from the comparison. The reason is unconfirmed.
