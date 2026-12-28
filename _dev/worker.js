import api from '../workers/read-api.js';
import sync from '../workers/spring-sync.js';
import { syncReports } from '../workers/sync-reports.js';

async function divisions(db) {
  const { results } = await db.prepare(`
    SELECT d.name FROM divisions d JOIN leagues l USING (league_id)
    WHERE l.code = ? ORDER BY d.division_id
  `).bind('PUHL').all();
  return results.map(row => row.name);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return Response.json({ divisions: await divisions(env.DB) });
    }
    return api.fetch(request, env, ctx);
  },

  // The local scheduled endpoint uses the same importer as the twice-daily job.
  async scheduled(event, env) {
    if (event.cron === '30 2,14 * * *') {
      const report = await syncReports(env.DB, '969992');
      console.log(report);
      if (report.errors.length) throw new Error(report.errors.join('; '));
    } else await sync.scheduled(event, env);
  }
};
