import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_CHAIN_ID,
  decodeEffectType,
  getDeployment,
  giwaSepolia,
  hasDeployment,
  marketplaceAbi,
  skillCollectionAbi,
  skillFactoryAbi,
  skillRegistryAbi,
  truncateAddress,
} from "./index.ts";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

test("giwaSepolia is chain 91342 with the public RPC and Blockscout explorer", () => {
  assert.equal(giwaSepolia.id, 91342);
  assert.equal(DEFAULT_CHAIN_ID, 91342);
  assert.equal(giwaSepolia.rpcUrls.default.http[0], "https://sepolia-rpc.giwa.io/");
  assert.equal(giwaSepolia.blockExplorers.default.url, "https://sepolia-explorer.giwa.io");
});

test("the committed GIWA Sepolia deployment has all four contract addresses", () => {
  assert.equal(hasDeployment(91342), true);
  const deployment = getDeployment(91342);
  assert.equal(deployment.chainId, 91342);
  for (const name of ["SkillRegistry", "SkillFactory", "SkillCollection", "Marketplace"] as const) {
    assert.match(deployment.contracts[name], ADDRESS_RE, `${name} address`);
  }
  assert.match(deployment.treasury, ADDRESS_RE);
});

test("getDeployment throws for an unknown chain", () => {
  assert.equal(hasDeployment(1), false);
  assert.throws(() => getDeployment(1), /No committed deployment for chain 1/);
});

test("generated ABIs are non-empty and expose the functions the apps call", () => {
  const names = (abi: readonly { type: string; name?: string }[]) =>
    abi.filter((item) => item.type === "function").map((item) => item.name);
  assert.ok(names(skillRegistryAbi).includes("getSkill"));
  assert.ok(names(skillRegistryAbi).includes("nextSkillId"));
  assert.ok(names(skillCollectionAbi).includes("balanceOfBatch"));
  assert.ok(names(skillCollectionAbi).includes("uri"));
  assert.ok(names(skillFactoryAbi).includes("createSkill"));
  assert.ok(names(marketplaceAbi).includes("buy"));
  assert.ok(names(marketplaceAbi).includes("priceOf"));
  assert.ok(names(marketplaceAbi).includes("sales"));
});

test("helpers", () => {
  assert.equal(truncateAddress("0xDA50Dbbb2F23ED79F20d433396f6dbcB7EF2A674"), "0xDA50…A674");
  assert.equal(truncateAddress("0x1234"), "0x1234");
  assert.equal(decodeEffectType("0x57494c445f4441554200000000000000000000000000000000000000000000000000"), "WILD_DAUB");
  assert.equal(decodeEffectType("not-hex"), "not-hex");
});
