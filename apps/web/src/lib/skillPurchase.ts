/**
 * Pure purchase math and gating for `Marketplace.buy` (contracts/src/Marketplace.sol).
 * hooks/useBuySkill.ts sends the value, SkillDetail/SkillCodexView render the gate.
 */

const BPS = 10_000n;

/** Units other buyers may mint ahead of us; their scarcity ramp is covered too. */
const RACE_UNITS = 5n;

/** Used only when the sale/pricing reads failed: a flat 10% over the quote. */
const FALLBACK_BUFFER_BPS = 11_000n;

/** The slice of `sales(skillId)` + `pricingParams()` the price ceiling needs. */
export interface SalePricing {
  readonly basePrice: bigint;
  readonly maxSupply: bigint;
  readonly minted: bigint;
  readonly scarcityBps: bigint;
}

/**
 * The highest unit price `buy` can charge by the time this purchase lands.
 * Any other purchase resets the demand-decay discount to zero, so a 50%-off
 * quote can double; this mirrors `_priceOf` with no discount and up to
 * RACE_UNITS more units minted. Contracts v2's `maxUnitPrice` can take this
 * value as-is.
 */
export function maxUnitPriceWei(quotedUnitPriceWei: bigint, amount: bigint, pricing: SalePricing | null): bigint {
  if (!pricing || pricing.maxSupply === 0n) return (quotedUnitPriceWei * FALLBACK_BUFFER_BPS) / BPS;

  // Others can only mint what still leaves room for our own `amount`.
  const room = pricing.maxSupply - pricing.minted - amount;
  const raced = room <= 0n ? 0n : room < RACE_UNITS ? room : RACE_UNITS;
  const minted = pricing.minted + raced;
  const ceiling = pricing.basePrice + (pricing.basePrice * pricing.scarcityBps * minted) / pricing.maxSupply / BPS;
  return ceiling > quotedUnitPriceWei ? ceiling : quotedUnitPriceWei;
}

/** `msg.value` for `buy(skillId, amount)`. The contract refunds whatever it does not charge in the same tx. */
export function buyValueWei(quotedUnitPriceWei: bigint, amount: bigint, pricing: SalePricing | null): bigint {
  return maxUnitPriceWei(quotedUnitPriceWei, amount, pricing) * amount;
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
