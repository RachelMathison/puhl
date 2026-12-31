import type { MiddlewareHandler } from "hono";
export function fail(status: number, error: string) {
  return Response.json({ error }, { status });
}
export const readOnly: MiddlewareHandler = async (c, next) => {
  const request = c.req.raw;
  if (request.method === "OPTIONS") c.res = new Response(null, { status: 204 });
  else if (!["GET", "HEAD"].includes(request.method))
    c.res = fail(405, "Read-only API");
  else await next();
  const response = c.res;
  const origin = request.headers.get("Origin") || "";
  const allowed =
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    /^https?:\/\/((www|puhl)\.)?portland\.hockey$/.test(origin) ||
    /^https?:\/\/(www\.)?darkknightshockey\.com$/.test(origin);
  if (allowed) response.headers.set("Access-Control-Allow-Origin", origin);
  response.headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  response.headers.set("Vary", "Origin");
  response.headers.set(
    "Cache-Control",
    response.ok
      ? (response.headers.get("Cache-Control") ?? "public, max-age=60")
      : "no-store",
  );
};
