import { runtime } from "../config.ts";
import sync from "../current-sync.ts";
import { syncReports } from "../sync-reports.ts";

export default {
  async scheduled(event: ScheduledController, env: { DB: D1Database }) {
    if (event.cron === "30 2,14 * * *") {
      const report = await syncReports(
        env.DB,
        (await runtime(env.DB)).activeSeason.subseason,
      );
      console.log(report);
      if (report.errors.length) throw new Error(report.errors.join("; "));
    } else await sync.scheduled(event, env);
  },
};
