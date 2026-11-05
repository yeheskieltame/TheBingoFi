import assert from "node:assert/strict";
import { test } from "node:test";

import { ESTABLISHED_AGE_MS, ESTABLISHED_MATCHES, isEstablished } from "./established.ts";

test("established: a day old, past 3 counted matches, or wallet-linked; a fresh guest is not", () => {
  const now = Date.parse("2026-11-05T12:00:00Z");
  const fresh = { walletLinked: false, createdAt: new Date(now - 60_000), matchesPlayed: 0 };
  assert.equal(isEstablished(fresh, now), false);
  assert.equal(isEstablished({ ...fresh, matchesPlayed: ESTABLISHED_MATCHES - 1 }, now), false);
  assert.equal(isEstablished({ ...fresh, matchesPlayed: ESTABLISHED_MATCHES }, now), true);
  assert.equal(isEstablished({ ...fresh, walletLinked: true }, now), true);
  assert.equal(isEstablished({ ...fresh, createdAt: new Date(now - ESTABLISHED_AGE_MS + 1) }, now), false);
  assert.equal(isEstablished({ ...fresh, createdAt: new Date(now - ESTABLISHED_AGE_MS) }, now), true);
  assert.equal(isEstablished({ ...fresh, createdAt: undefined }, now), false, "an unknown account");
});
