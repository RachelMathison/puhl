import { readConfig } from "../workers/config.ts";
import { getPlatformProxy } from "wrangler";
import { syncReports, syncPlayoffPlayers } from "../workers/sync-reports.ts";

const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: "_dev/wrangler.jsonc",
  persist: { path: "_dev/.wrangler/state/v3" },
  remoteBindings: false,
});
try {
  const {active_season:activeKey,seasons}=await readConfig(proxy.env.DB);
  const key =
    process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? activeKey;
  if (!Object.hasOwn(seasons, key)) throw new Error("Unknown season: " + key);
  const { subseason, playoff_subseason:playoff } = seasons[key as keyof typeof seasons];
  if (!process.argv.includes("--playoffs-only")) {
    const report = await syncReports(proxy.env.DB, subseason);
    console.log(report);
    if (report.errors.length) process.exitCode = 1;
  }
  if (playoff)
    console.log(await syncPlayoffPlayers(proxy.env.DB, subseason, playoff));
} finally {
  await proxy.dispose();
}
