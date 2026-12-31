import { Hono } from "hono";
import { editor } from "./seasons.ts";
import { verifyWithJwks } from "hono/jwt";

type Bindings = {
  ASSETS: Fetcher;
  DB: D1Database;
  ACCESS_TEAM: string;
  ACCESS_AUD: string;
};
type Run = {
  season_key: string;
  started_at: string;
  finished_at: string | null;
  status: string;
};
const admin = new Hono<{
  Bindings: Bindings;
  Variables: { email: string; styleNonce: string };
}>();

admin.use("*", async (c, next) => {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  c.set("styleNonce", nonce);
  c.header("Cache-Control", "private, no-store");
  c.header(
    "Content-Security-Policy",
    `default-src 'none'; script-src 'self'; connect-src 'self'; img-src https://puhl.portland.hockey; style-src 'self' 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
  );
  const { ACCESS_TEAM, ACCESS_AUD } = c.env;
  if (!ACCESS_TEAM || !/^[a-z0-9-]+$/.test(ACCESS_TEAM) || !ACCESS_AUD?.trim())
    return c.text("Access is not configured", 503);
  const token = c.req.header("Cf-Access-Jwt-Assertion");
  if (!token) return c.text("Sign in through Cloudflare Access", 401);
  const iss = `https://${ACCESS_TEAM}.cloudflareaccess.com`;
  try {
    const claims = await verifyWithJwks(token, {
      jwks_uri: `${iss}/cdn-cgi/access/certs`,
      allowedAlgorithms: ["RS256"],
      verification: { iss, aud: ACCESS_AUD },
    });
    if (
      typeof claims.exp !== "number" ||
      typeof claims.email !== "string" ||
      !claims.email
    )
      return c.text("User identity required", 403);
    c.set("email", claims.email);
  } catch {
    return c.text("Access verification failed", 403);
  }
  await next();
});

async function recent(db: D1Database) {
  return (
    await db
      .prepare(
        `SELECT season_key, started_at, finished_at, status
    FROM sync_runs ORDER BY run_id DESC LIMIT 20`,
      )
      .all<Run>()
  ).results;
}

admin.onError(
  () =>
    new Response("Dashboard unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    }),
);
admin.get("/api/syncs", async (c) => c.json(await recent(c.env.DB)));
admin.route("/api/seasons", editor);
admin.get("*", async (c) => {
  const response = await c.env.ASSETS.fetch(c.req.raw);
  if (
    response.status === 200 &&
    response.headers.get("Content-Type")?.includes("text/html")
  ) {
    const html = await response.text();
    return c.html(
      html.replace(
        "<head>",
        `<head><meta name="style-nonce" content="${c.get("styleNonce")}">`,
      ),
    );
  }
  const asset = c.newResponse(response.body, response);
  asset.headers.set("Cache-Control", "private, no-store");
  return asset;
});
export default admin;
