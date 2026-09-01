import assert from "node:assert/strict";
import { test } from "node:test";

import { APP_URL, normalizeOrigin } from "./env.ts";
import { appPath, localePath } from "./links.ts";

test("appPath joins the app origin with a path and keeps the query", () => {
  assert.equal(appPath("/play?code=ABCD"), `${APP_URL}/play?code=ABCD`);
  assert.equal(appPath("/"), `${APP_URL}/`);
});

test("localePath prefixes the locale and normalises the root", () => {
  assert.equal(localePath("en"), "/en");
  assert.equal(localePath("ko", "/"), "/ko");
  assert.equal(localePath("ko", "/anything"), "/ko/anything");
});

test("normalizeOrigin drops a single trailing slash", () => {
  assert.equal(normalizeOrigin("https://thebingofi.xyz/"), "https://thebingofi.xyz");
  assert.equal(normalizeOrigin("https://thebingofi.xyz"), "https://thebingofi.xyz");
  assert.equal(normalizeOrigin("http://localhost:3002/"), "http://localhost:3002");
});
