/**
 * Pure purchase math and gating for `Marketplace.buy(id, amount, maxTotal, deadline)`.
 * hooks/useBuySkill.ts sends the value, SkillDetail/SkillCodexView render the gate.
 */

const BPS = 10_000n;

/** Units other buyers may mint ahead of us; their scarcity ramp is covered too. */
const RACE_UNITS = 5n;

/** Used only when the sale/pricing reads failed: a flat 10% over the quote. */
const FALLBACK_BUFFER_BPS = 11_000n;

/** Seconds a signed `buy` stays valid. */
export const BUY_DEADLINE_SECONDS = 600n;

/** Sale terms + stock + `pricingParams().scarcityBps`: what the ceiling needs. */
export interface SalePricing {
  readonly basePrice: bigint;
  readonly maxSupply: bigint;
  readonly minted: bigint;
  readonly scarcityBps: bigint;
}

/** Marketplace._quote without the drought discount: `amount` units starting at `minted`. */
function undiscountedTotal(pricing: SalePricing, minted: bigint, amount: bigint): bigint {
  const scale = pricing.maxSupply * BPS;
  const ramp = pricing.scarcityBps * (amount * minted + (amount * (amount - 1n)) / 2n);
  return (pricing.basePrice * (amount * scale + ramp)) / scale;
}

/**
 * `maxTotal` for `buy(id, amount, maxTotal, deadline)`, also sent as `msg.value`
 * (the contract charges the live total and refunds the rest). Another purchase
 * landing first resets the drought discount and moves the ramp, so this is the
 * undiscounted price after up to RACE_UNITS more units, never below the quote.
 */
export function maxTotalWei(quoteWei: bigint, amount: bigint, pricing: SalePricing | null): bigint {
  if (!pricing || pricing.maxSupply === 0n) return (quoteWei * FALLBACK_BUFFER_BPS) / BPS;

  // Others can only mint what still leaves room for our own `amount`.
  const room = pricing.maxSupply - pricing.minted - amount;
  const raced = room <= 0n ? 0n : room < RACE_UNITS ? room : RACE_UNITS;
  const ceiling = undiscountedTotal(pricing, pricing.minted + raced, amount);
  return ceiling > quoteWei ? ceiling : quoteWei;
}

/** What the buy slot shows: the Buy button, a network switch, or a disabled state. */
export type BuyGate = "soldOut" | "unavailable" | "connect" | "wrongNetwork" | "ready";

export interface BuyGateInput {
  readonly walletConnected: boolean;
  readonly wrongNetwork: boolean;
  /** `undefined` while the sale has not loaded. */
  readonly saleActive: boolean | undefined;
  /** `undefined` while the sale has not loaded. */
  readonly remaining: bigint | undefined;
  readonly entryActive: boolean;
  readonly priceKnown: boolean;
}

export function buyGate(input: BuyGateInput): BuyGate {
  if (input.remaining !== undefined && input.remaining <= 0n) return "soldOut";
  if (input.saleActive === false || !input.entryActive) return "unavailable";
  if (!input.walletConnected) return "connect";
  if (input.wrongNetwork) return "wrongNetwork";
  if (input.saleActive !== true || !input.priceKnown) return "unavailable";
  return "ready";
}

/** Largest amount the stepper offers: stock left, capped by the sale's per-transaction limit. */
export function maxBuyAmount(remaining: bigint, maxPerTx: number | undefined): number {
  const stock = remaining > 0n ? Number(remaining) : 1;
  return maxPerTx && maxPerTx > 0 ? Math.min(stock, maxPerTx) : stock;
}
