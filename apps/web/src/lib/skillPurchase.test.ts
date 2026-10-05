import assert from "node:assert/strict";
import { test } from "node:test";

import { buyGate, maxBuyAmount, maxTotalWei, type BuyGateInput, type SalePricing } from "./skillPurchase.ts";

const ETH = 10n ** 18n;
const base = ETH / 1000n; // 0.001 ETH

/** Marketplace._quote, unit by unit: the ramp per unit, the drought discount on the first unit only. */
function contractQuote(pricing: SalePricing, amount: bigint, discountBps: bigint): bigint {
  const scale = pricing.maxSupply * 10_000n;
  let total = 0n;
  for (let i = 0n; i < amount; i++) {
    total += pricing.basePrice + (pricing.basePrice * pricing.scarcityBps * (pricing.minted + i)) / scale;
  }
  const first = pricing.basePrice + (pricing.basePrice * pricing.scarcityBps * pricing.minted) / scale;
  return total - (first * discountBps) / 10_000n;
}

const common: SalePricing = { basePrice: base, maxSupply: 1000n, minted: 200n, scarcityBps: 10_000n };

test("maxTotalWei: a discounted quote is lifted to the undiscounted total after the race headroom", () => {
  const quote = contractQuote(common, 3n, 5_000n);
  const ceiling = maxTotalWei(quote, 3n, common);
  // Someone buys 5 units first: the discount resets and the ramp moves by 5 units.
  const afterRace = contractQuote({ ...common, minted: common.minted + 5n }, 3n, 0n);
  assert.ok(ceiling >= afterRace - 3n && ceiling <= afterRace + 3n, "matches the contract within rounding");
  assert.ok(ceiling > quote);
});

test("maxTotalWei: race headroom never counts units that would leave no room for this purchase", () => {
  const superRare: SalePricing = { basePrice: base, maxSupply: 10n, minted: 7n, scarcityBps: 10_000n };
  // 3 left, buying 2: only 1 unit can be minted ahead of us.
  assert.equal(maxTotalWei(0n, 2n, superRare), contractQuote({ ...superRare, minted: 8n }, 2n, 0n));
  // 3 left, buying 3: nobody else can buy first without selling us out.
  assert.equal(maxTotalWei(0n, 3n, superRare), contractQuote(superRare, 3n, 0n));
});

test("maxTotalWei: never goes below the live quote", () => {
  const quote = contractQuote(common, 1n, 0n) * 3n;
  assert.equal(maxTotalWei(quote, 1n, common), quote);
});

test("maxTotalWei: falls back to quote + 10% when the pricing reads failed", () => {
  assert.equal(maxTotalWei(1_000n, 1n, null), 1_100n);
  assert.equal(maxTotalWei(1_000n, 1n, { ...common, maxSupply: 0n }), 1_100n);
});

const ready: BuyGateInput = {
  walletConnected: true,
  wrongNetwork: false,
  saleActive: true,
  remaining: 10n,
  entryActive: true,
  priceKnown: true,
};

test("buyGate: ready when every condition holds", () => {
  assert.equal(buyGate(ready), "ready");
});

test("buyGate: sold out wins over everything", () => {
  assert.equal(buyGate({ ...ready, remaining: 0n, walletConnected: false, wrongNetwork: true }), "soldOut");
});

test("buyGate: an inactive sale or skill is unavailable, even on the wrong network", () => {
  assert.equal(buyGate({ ...ready, saleActive: false, wrongNetwork: true }), "unavailable");
  assert.equal(buyGate({ ...ready, entryActive: false }), "unavailable");
});

test("buyGate: no wallet asks to connect", () => {
  assert.equal(buyGate({ ...ready, walletConnected: false }), "connect");
});

test("buyGate: the wrong network asks to switch, even before the price loads", () => {
  assert.equal(buyGate({ ...ready, wrongNetwork: true }), "wrongNetwork");
  assert.equal(buyGate({ ...ready, wrongNetwork: true, priceKnown: false, saleActive: undefined }), "wrongNetwork");
});

test("buyGate: unavailable while the sale or price is still loading", () => {
  assert.equal(buyGate({ ...ready, saleActive: undefined, remaining: undefined }), "unavailable");
  assert.equal(buyGate({ ...ready, priceKnown: false }), "unavailable");
});

test("maxBuyAmount: stock left, capped by the per-transaction limit", () => {
  assert.equal(maxBuyAmount(10n, 3), 3);
  assert.equal(maxBuyAmount(2n, 5), 2);
  assert.equal(maxBuyAmount(0n, 5), 1);
  assert.equal(maxBuyAmount(7n, undefined), 7);
});
