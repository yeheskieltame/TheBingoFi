"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWaitForTransactionReceipt, useWriteContract } from "wagmi";

import { SKILL_OWNERSHIP_QUERY_KEY } from "@/hooks/useSkillOwnership";
import { buyErrorKind } from "@/lib/buyError";
import { contractAddresses, giwaSepolia, marketplaceAbi, publicClient } from "@/lib/chain";
import { buyValueWei, type SalePricing } from "@/lib/skillPurchase";

const marketplace = { address: contractAddresses.marketplace, abi: marketplaceAbi } as const;

/**
 * Re-reads the live quote and the pricing inputs right before sending: the
 * price on screen can be 30s old, and one purchase in between resets the
 * discount. A failed read yields null and the caller falls back.
 */
async function readLivePricing(skillId: bigint): Promise<{ unitPrice: bigint | null; pricing: SalePricing | null }> {
  const [price, sale, params] = await Promise.allSettled([
    publicClient.readContract({ ...marketplace, functionName: "priceOf", args: [skillId] }),
    publicClient.readContract({ ...marketplace, functionName: "sales", args: [skillId] }),
    publicClient.readContract({ ...marketplace, functionName: "pricingParams" }),
  ]);
  const unitPrice = price.status === "fulfilled" ? (price.value as bigint) : null;
  if (sale.status !== "fulfilled" || params.status !== "fulfilled") return { unitPrice, pricing: null };
  const [basePrice, maxSupply, minted] = sale.value as readonly [bigint, bigint, bigint, boolean, bigint];
  const [scarcityBps] = params.value as readonly [bigint, bigint, bigint, bigint];
  return { unitPrice, pricing: { basePrice, maxSupply, minted, scarcityBps } };
}

/**
 * Wraps Marketplace.buy(skillId, amount) - payable, `msg.value` sized by
 * lib/skillPurchase.ts's `buyValueWei` (enough to survive a discount reset;
 * the contract refunds the excess in the same tx). Exposes the wagmi write +
 * receipt-wait lifecycle as one simple status, with failures reduced to a
 * `BuyErrorKind` the UI localizes.
 *
 * The write is pinned to GIWA Sepolia: a wallet on any other chain gets a
 * ChainMismatchError instead of sending ETH there. `buy` resets the previous
 * attempt itself and ignores calls while one is in flight.
 */
export function useBuySkill() {
  const queryClient = useQueryClient();
  const { writeContractAsync, data: hash, error: writeError, isPending, reset } = useWriteContract();
  const {
    isLoading: isConfirming,
    isSuccess: isConfirmed,
    error: receiptError,
  } = useWaitForTransactionReceipt({ hash, chainId: giwaSepolia.id });

  // The ref blocks a second click synchronously; the state disables the button
  // while the pre-send reads run (wagmi's isPending only starts at the write).
  const inFlight = useRef(false);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    if (isConfirmed) void queryClient.invalidateQueries({ queryKey: SKILL_OWNERSHIP_QUERY_KEY });
  }, [isConfirmed, queryClient]);

  const buy = useCallback(
    async (skillId: number, amount: number, quotedUnitPriceWei: bigint) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPreparing(true);
      reset();
      try {
        const live = await readLivePricing(BigInt(skillId));
        await writeContractAsync({
          ...marketplace,
          chainId: giwaSepolia.id,
          functionName: "buy",
          args: [BigInt(skillId), BigInt(amount)],
          value: buyValueWei(live.unitPrice ?? quotedUnitPriceWei, BigInt(amount), live.pricing),
        });
      } finally {
        inFlight.current = false;
        setPreparing(false);
      }
    },
    [reset, writeContractAsync],
  );

  const error = writeError ?? receiptError;

  return {
    buy,
    hash,
    isSubmitting: preparing || isPending,
    isConfirming,
    isConfirmed,
    errorKind: error ? buyErrorKind(error) : null,
  };
}
