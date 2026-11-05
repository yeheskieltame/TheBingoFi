import assert from "node:assert/strict";
import { test } from "node:test";

import { EngineError } from "@thebingofi/engine";

import { createFaucet, createInMemoryFaucetStore, loadFaucetConfig, type FaucetChain } from "./faucet.ts";

const WALLET = "0x00000000000000000000000000000000000000aa";
const OTHER_WALLET = "0x00000000000000000000000000000000000000bb";
const HOUR = 60 * 60 * 1000;

function setup(opts: { played?: number; walletBalance?: bigint; faucetBalance?: bigint; dailyLimit?: number } = {}) {
  let clock = new Date("2026-11-05T00:00:00Z");
  const sent: { to: string; wei: bigint }[] = [];
  const chain: FaucetChain = {
    address: "0x00000000000000000000000000000000000000fa",
    async balanceOf(address) {
      return address === this.address ? (opts.faucetBalance ?? 10n ** 18n) : (opts.walletBalance ?? 0n);
    },
    async send(to, wei) {
      sent.push({ to, wei });
      return `0xhash${sent.length}`;
    },
  };
  const faucet = createFaucet({
    config: { amountWei: 1000n, maxBalanceWei: 1000n, cooldownMs: 24 * HOUR, dailyLimit: opts.dailyLimit ?? 50 },
    chain,
    store: createInMemoryFaucetStore(),
    matchesPlayed: async () => opts.played ?? 1,
    now: () => clock,
  });
  return { faucet, sent, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => err instanceof EngineError && err.code === code);
}

test("a linked player who finished a match gets one drip per cooldown", async () => {
  const { faucet, sent, advance } = setup();
  assert.equal((await faucet.view("a", WALLET)).status, "ready");

  const claim = await faucet.claim("a", WALLET);
  assert.deepEqual(sent, [{ to: WALLET, wei: 1000n }]);
  assert.equal(claim.txHash, "0xhash1");

  const view = await faucet.view("a", WALLET);
  assert.equal(view.status, "cooldown");
  assert.equal(view.nextClaimAt, claim.nextClaimAt);
  await rejectsWith(faucet.claim("a", WALLET), "FAUCET_NOT_READY");

  advance(24 * HOUR);
  assert.equal((await faucet.view("a", WALLET)).status, "ready");
});

test("the cooldown follows the wallet too, so a second account can't reuse it", async () => {
  const { faucet } = setup();
  await faucet.claim("a", WALLET);
  assert.equal((await faucet.view("b", WALLET)).status, "cooldown");
  assert.equal((await faucet.view("b", OTHER_WALLET)).status, "ready");
});

test("a double click sends once", async () => {
  const { faucet, sent } = setup();
  const results = await Promise.allSettled([faucet.claim("a", WALLET), faucet.claim("a", WALLET)]);
  assert.deepEqual(
    results.map((r) => r.status),
    ["fulfilled", "rejected"],
  );
  assert.equal(sent.length, 1);
});

test("each requirement blocks with its own status", async () => {
  assert.equal((await setup().faucet.view("a", null)).status, "linkWallet");
  assert.equal((await setup({ played: 0 }).faucet.view("a", WALLET)).status, "playFirst");
  assert.equal((await setup({ walletBalance: 1000n }).faucet.view("a", WALLET)).status, "funded");
  assert.equal((await setup({ faucetBalance: 999n }).faucet.view("a", WALLET)).status, "empty");
  await rejectsWith(setup({ faucetBalance: 999n }).faucet.claim("a", WALLET), "FAUCET_UNAVAILABLE");
});

test("the daily budget caps claims across all accounts", async () => {
  const { faucet } = setup({ dailyLimit: 1 });
  await faucet.claim("a", WALLET);
  assert.equal((await faucet.view("b", OTHER_WALLET)).status, "empty");
});

test("config rejects values that would switch the limits off", () => {
  assert.throws(() => loadFaucetConfig({ FAUCET_COOLDOWN_HOURS: "abc" }));
  assert.throws(() => loadFaucetConfig({ FAUCET_DAILY_LIMIT: "0" }));
  assert.throws(() => loadFaucetConfig({ FAUCET_AMOUNT_ETH: "0" }));
  assert.equal(loadFaucetConfig({}).amountWei, 10n ** 15n);
});
