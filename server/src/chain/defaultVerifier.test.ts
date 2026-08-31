/**
 * Unit tests for the chain-address RESOLUTION logic only (env vars vs the
 * committed deployment vs "not configured"). Never invokes the returned
 * verifier, so no RPC endpoint is needed. Chain calls themselves are covered by
 * reader.test.ts (mocked) and chain.integration.test.ts (real anvil).
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Deployment } from "@thebingofi/chain";

import { createDefaultLoadoutVerifier, resolveChainAddresses } from "./defaultVerifier.ts";

const FIXTURE: Deployment = {
  chainId: 91342,
  contracts: {
    SkillRegistry: "0x453Ea80704A0d28c6a174c2eDACf49762813f308",
    SkillFactory: "0x1923eBbDd522c7FAd8BfCD8741372bff62109871",
    SkillCollection: "0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077",
    Marketplace: "0xb3f468350c16906AA4E201CE4f7D464e0fb46D48",
  },
  treasury: "0xDA50Dbbb2F23ED79F20d433396f6dbcB7EF2A674",
  timestamp: 1785401476,
};

test("returns undefined when no env vars and no deployment exist", () => {
  assert.equal(createDefaultLoadoutVerifier({}, null), undefined);
});

test("returns undefined when only REGISTRY_ADDRESS is set (COLLECTION_ADDRESS missing)", () => {
  assert.equal(
    createDefaultLoadoutVerifier({ REGISTRY_ADDRESS: "0x1111111111111111111111111111111111111111" }, null),
    undefined,
  );
});

test("returns a verifier when both env vars are set", () => {
  const verifier = createDefaultLoadoutVerifier(
    {
      REGISTRY_ADDRESS: "0x1111111111111111111111111111111111111111",
      COLLECTION_ADDRESS: "0x2222222222222222222222222222222222222222",
    },
    null,
  );
  assert.equal(typeof verifier, "function");
});

test("falls back to the deployment when no env vars are set", () => {
  assert.deepEqual(resolveChainAddresses({}, FIXTURE), {
    registryAddress: FIXTURE.contracts.SkillRegistry,
    collectionAddress: FIXTURE.contracts.SkillCollection,
  });
  assert.equal(typeof createDefaultLoadoutVerifier({}, FIXTURE), "function");
});

test("env vars take priority over the deployment when both are present", () => {
  const resolved = resolveChainAddresses(
    {
      REGISTRY_ADDRESS: "0x1111111111111111111111111111111111111111",
      COLLECTION_ADDRESS: "0x2222222222222222222222222222222222222222",
    },
    FIXTURE,
  );
  assert.equal(resolved?.registryAddress, "0x1111111111111111111111111111111111111111");
});

test("the committed default deployment resolves without any env", () => {
  assert.equal(typeof createDefaultLoadoutVerifier({}), "function");
});
