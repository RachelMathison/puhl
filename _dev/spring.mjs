import { getPlatformProxy } from 'wrangler';
import { syncSpring } from '../workers/spring-sync.js';
import { syncReports } from '../workers/sync-reports.js';
import { setTimeout as wait } from 'node:timers/promises';

const watch = process.argv.includes('--watch');
do {
  const proxy = await getPlatformProxy({configPath:'_dev/wrangler.jsonc',persist:{path:'_dev/.wrangler/state/v3'},remoteBindings:false});
  try {
    const report = await syncSpring(proxy.env.DB);
    console.log(new Date(), report);
    if (!report.busy) {
      const totals = await syncReports(proxy.env.DB, '969992');
      console.log(totals);
      if (!watch && (report.errors.length || totals.errors.length)) process.exitCode = 1;
    }
  } finally {
    await proxy.dispose();
  }
  if (watch) {
    const next = new Date();
    next.setUTCHours(next.getUTCHours()<2 ? 2 : next.getUTCHours()<14 ? 14 : 26,0,0,0);
    console.log('Next sync',next);
    await wait(Math.max(0,next-Date.now()));
  }
} while (watch);
