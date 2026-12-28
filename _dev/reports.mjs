import { getPlatformProxy } from 'wrangler';
import { syncReports } from '../workers/sync-reports.js';

const proxy = await getPlatformProxy({configPath:'_dev/wrangler.jsonc', persist:{path:'_dev/.wrangler/state/v3'},remoteBindings:false});
try {
  for (const season of ['964738','969992']) {
    const report = await syncReports(proxy.env.DB,season);
    console.log(report);
    if (report.errors.length) process.exitCode=1;
  }
} finally { await proxy.dispose(); }
