"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWaitForTransactionReceipt, useWriteContract } from "wagmi";

import { SKILL_OWNERSHIP_QUERY_KEY } from "@/hooks/useSkillOwnership";
import { buyErrorKind } from "@/lib/buyError";
import { contractAddresses, giwaSepolia, marketplaceAbi, publicClient, skillCollectionAbi } from "@/lib/chain";
import { BUY_DEADLINE_SECONDS, maxTotalWei, type SalePricing } from "@/lib/skillPurchase";

const marketplace = { address: contractAddresses.marketplace, abi: marketplaceAbi } as const;
const collection = { address: contractAddresses.collection, abi: skillCollectionAbi } as const;

/**
 * Re-reads the live total and the pricing inputs right before sending: the
 * price on screen can be 30s old, and one purchase in between resets the
 * discount. A failed read yields null and the caller falls back.
 */
async function readLivePricing(
  skillId: bigint,
  amount: bigint,
): Promise<{ total: bigint | null; pricing: SalePricing | null }> {
  const [quote, sale, params, maxSupply, minted] = await Promise.allSettled([
    publicClient.readContract({ ...marketplace, functionName: "quote", args: [skillId, amount] }),
    publicClient.readContract({ ...marketplace, functionName: "sales", args: [skillId] }),
    publicClient.readContract({ ...marketplace, functionName: "pricingParams" }),
    publicClient.readContract({ ...collection, functionName: "maxSupply", args: [skillId] }),
    publicClient.readContract({ ...collection, functionName: "totalSupply", args: [skillId] }),
  ]);
  const total = quote.status === "fulfilled" ? quote.value : null;
  if (
    sale.status !== "fulfilled" ||
    params.status !== "fulfilled" ||
    maxSupply.status !== "fulfilled" ||
    minted.status !== "fulfilled"
  ) {
    return { total, pricing: null };
  }
  return {
    total,
    pricing: {
      basePrice: sale.value.basePrice,
      maxSupply: maxSupply.value,
      minted: minted.value,
      scarcityBps: BigInt(params.value.scarcityBps),
    },
  };
}

/**
 * Wraps Marketplace.buy(id, amount, maxTotal, deadline) - payable. `maxTotal`
 * (also `msg.value`) comes from lib/skillPurchase.ts's `maxTotalWei`; the
 * contract charges the live total and refunds the rest in the same tx.
 * Exposes the wagmi write + receipt-wait lifecycle as one simple status, with
 * failures reduced to a `BuyErrorKind` the UI localizes.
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
        const units = BigInt(amount);
        const live = await readLivePricing(BigInt(skillId), units);
        const maxTotal = maxTotalWei(live.total ?? quotedUnitPriceWei * units, units, live.pricing);
        const deadline = BigInt(Math.floor(Date.now() / 1000)) + BUY_DEADLINE_SECONDS;
        await writeContractAsync({
          ...marketplace,
          chainId: giwaSepolia.id,
          functionName: "buy",
          args: [BigInt(skillId), units, maxTotal, deadline],
          value: maxTotal,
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
