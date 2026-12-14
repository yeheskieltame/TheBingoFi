import assert from "node:assert/strict";
import { test } from "node:test";

import { accountEstablished, ESTABLISHED_AGE_MS, ESTABLISHED_MATCHES, isEstablished } from "./established.ts";
import { createIdentityStore } from "./identity.ts";

test("BIN-96: established needs a day of age AND 3 qualifying matches; either alone is not enough", () => {
  const now = Date.parse("2026-11-05T12:00:00Z");
  const aged = { createdAt: new Date(now - ESTABLISHED_AGE_MS), establishedMatches: ESTABLISHED_MATCHES };
  assert.equal(isEstablished(aged, now), true);
  assert.equal(isEstablished({ ...aged, establishedMatches: ESTABLISHED_MATCHES - 1 }, now), false, "age alone");
  assert.equal(
    isEstablished({ ...aged, createdAt: new Date(now - ESTABLISHED_AGE_MS + 1) }, now),
    false,
    "matches alone",
  );
  assert.equal(isEstablished({ ...aged, createdAt: undefined }, now), false, "an unknown account");
});

test("BIN-96: accountEstablished reads the age and the qualifying-match count; a wallet changes nothing", async () => {
  const base = createIdentityStore(undefined);
  const identity = { ...base, createdAt: async () => new Date(Date.now() - ESTABLISHED_AGE_MS) };
  const { playerId } = await base.hello();
  await base.linkWallet(playerId, `0x${"c".repeat(40)}`);
  assert.equal(await accountEstablished(identity, playerId), false, "an aged, wallet-linked account with no matches");
  for (let i = 0; i < ESTABLISHED_MATCHES; i++) await base.addEstablishedMatch(playerId);
  assert.equal(await accountEstablished(identity, playerId), true);
  assert.equal(await accountEstablished(base, playerId), false, "the same matches on a brand-new account");
});
