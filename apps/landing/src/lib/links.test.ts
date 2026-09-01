import assert from "node:assert/strict";
import { test } from "node:test";

import { APP_URL } from "./env.ts";
import { appPath, explorerAddressUrl, localePath } from "./links.ts";

test("appPath joins the app origin with a path and keeps the query", () => {
  assert.equal(appPath("/play?code=ABCD"), `${APP_URL}/play?code=ABCD`);
  assert.equal(appPath("/"), `${APP_URL}/`);
});

test("localePath prefixes the locale and normalises the root", () => {
  assert.equal(localePath("en"), "/en");
  assert.equal(localePath("ko", "/"), "/ko");
  assert.equal(localePath("ko", "/anything"), "/ko/anything");
});

test("explorerAddressUrl targets the GIWA Sepolia explorer", () => {
  assert.equal(
    explorerAddressUrl("0xb3f468350c16906AA4E201CE4f7D464e0fb46D48"),
    "https://sepolia-explorer.giwa.io/address/0xb3f468350c16906AA4E201CE4f7D464e0fb46D48",
  );
});
