import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { sign } from "hono/jwt";
import admin from "../workers/admin/index.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const jwk = (key) => ({
  ...key.export({ format: "jwk" }),
  kid: "test",
  alg: "RS256",
});
const iss = "https://example.cloudflareaccess.com";
globalThis.fetch = async (url) => {
  assert.equal(url, iss + "/cdn-cgi/access/certs");
  return Response.json({ keys: [jwk(publicKey)] });
};
let reads = 0;
const DB = {
  prepare() {
    reads++;
    return {
      all: async () => ({
        results: [{ season_key: "<test>", status: "running" }],
      }),
    };
  },
};
const env = {
  ASSETS: {
    fetch: () =>
      new Response("<head></head>admin shell", {
        headers: { "Content-Type": "text/html", "Cache-Control": "public" },
      }),
  },
  ACCESS_TEAM: "example",
  ACCESS_AUD: "admin",
  DB,
};
const token = (overrides) =>
  sign(
    {
      iss,
      aud: ["admin"],
      email: "admin@example.org",
      exp: Math.floor(Date.now() / 1000) + 60,
      ...overrides,
    },
    jwk(privateKey),
    "RS256",
  );
const request = (path, jwt) =>
  admin.request(
    path,
    { headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {} },
    env,
  );
assert.equal(
  (await admin.request("/", {}, { ...env, ACCESS_AUD: "" })).status,
  503,
);
for (const path of ["/", "/api/syncs", "/api/seasons", "/assets/app.js"]) {
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path, "invalid")).status, 403);
  for (const claims of [
    { aud: ["other"] },
    { iss: "other" },
    { exp: 1 },
    { email: null },
  ])
    assert.equal((await request(path, await token(claims))).status, 403);
}
assert.equal(reads, 0);
const valid = await token({});
const page = await request("/", valid);
assert.equal(page.status, 200);
assert.match(page.headers.get("cache-control"), /no-store/);
const nonce = page.headers
  .get("content-security-policy")
  .match(/'nonce-([a-f0-9]+)'/)[1];
assert.equal(
  await page.text(),
  `<head><meta name="style-nonce" content="${nonce}"></head>admin shell`,
);
assert.doesNotMatch(
  (await request("/", valid)).headers.get("content-security-policy"),
  new RegExp(nonce),
);
assert.equal(
  (await (await request("/api/syncs", valid)).json())[0].status,
  "running",
);
console.log("Admin access and dashboard tests passed");
