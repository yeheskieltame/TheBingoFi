import assert from "node:assert/strict";
import { test } from "node:test";

import { buyGate, buyValueWei, maxUnitPriceWei, type BuyGateInput, type SalePricing } from "./skillPurchase.ts";

const ETH = 10n ** 18n;
const base = ETH / 1000n; // 0.001 ETH

/** Marketplace._priceOf, for checking the ceiling against the contract formula. */
function contractPrice(pricing: SalePricing, discountBps: bigint): bigint {
  const premium = (pricing.basePrice * pricing.scarcityBps * pricing.minted) / pricing.maxSupply / 10_000n;
  return ((pricing.basePrice + premium) * (10_000n - discountBps)) / 10_000n;
}

const common: SalePricing = { basePrice: base, maxSupply: 1000n, minted: 200n, scarcityBps: 10_000n };

test("maxUnitPriceWei: a 50%-off quote is lifted back to the full price plus the race headroom", () => {
  const quote = contractPrice(common, 5_000n);
  const ceiling = maxUnitPriceWei(quote, 1n, common);
  // Someone buys 5 units first: discount resets, scarcity ramps by 5 units.
  const afterRace = contractPrice({ ...common, minted: common.minted + 5n }, 0n);
  assert.equal(ceiling, afterRace);
  assert.ok(ceiling >= quote * 2n, "covers the full discount reset");
});

test("maxUnitPriceWei: an undiscounted quote still gets the scarcity headroom", () => {
  const quote = contractPrice(common, 0n);
  const ceiling = maxUnitPriceWei(quote, 1n, common);
  assert.ok(ceiling > quote);
  assert.equal(ceiling, contractPrice({ ...common, minted: 205n }, 0n));
});

test("maxUnitPriceWei: race headroom never counts units that would leave no room for this purchase", () => {
  const superRare: SalePricing = { basePrice: base, maxSupply: 10n, minted: 7n, scarcityBps: 10_000n };
  // 3 left, buying 2: only 1 unit can be minted ahead of us.
  assert.equal(maxUnitPriceWei(0n, 2n, superRare), contractPrice({ ...superRare, minted: 8n }, 0n));
  // 3 left, buying 3: nobody else can buy first without selling us out.
  assert.equal(maxUnitPriceWei(0n, 3n, superRare), contractPrice(superRare, 0n));
});

test("maxUnitPriceWei: never goes below the live quote", () => {
  const quote = contractPrice(common, 0n) * 3n;
  assert.equal(maxUnitPriceWei(quote, 1n, common), quote);
});

test("maxUnitPriceWei: falls back to quote + 10% when the pricing reads failed", () => {
  assert.equal(maxUnitPriceWei(1_000n, 1n, null), 1_100n);
  assert.equal(maxUnitPriceWei(1_000n, 1n, { ...common, maxSupply: 0n }), 1_100n);
});

test("buyValueWei: the ceiling times the amount", () => {
  const quote = contractPrice(common, 2_500n);
  assert.equal(buyValueWei(quote, 3n, common), maxUnitPriceWei(quote, 3n, common) * 3n);
  assert.equal(buyValueWei(1_000n, 2n, null), 2_200n);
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
