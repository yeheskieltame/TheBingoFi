"use client";

import { useCallback, useEffect, useState } from "react";

import { contractAddresses, marketplaceAbi, publicClient, skillCollectionAbi } from "@/lib/chain";

/**
 * A sale plus its stock. The sale terms come from Marketplace.sales(id); the
 * stock (cap and circulating supply) lives on the SkillCollection. `basePrice`
 * is the listing price only - quote purchases with `quote`/`priceOf`.
 */
export interface SaleInfo {
  readonly basePrice: bigint;
  readonly maxSupply: bigint;
  readonly minted: bigint;
  /** The sale is open (the registry's `active` flag is on the catalog entry). */
  readonly active: boolean;
  readonly lastPurchaseAt: bigint;
  readonly maxPerTx: number;
  /** 0 = unlimited. */
  readonly maxPerWallet: number;
}

interface RawSale {
  readonly basePrice: bigint;
  readonly lastPurchaseAt: bigint;
  readonly maxPerTx: number;
  readonly maxPerWallet: number;
  readonly open: boolean;
}

/** Reads each id's sale terms and stock for /market. An id with no sale is left out (basePrice 0). */
export function useMarketplaceSales(skillIds: readonly number[]) {
  const [sales, setSales] = useState<ReadonlyMap<number, SaleInfo>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);
  const idsKey = skillIds.join(",");

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (skillIds.length === 0) {
        setSales(new Map());
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const entries = await Promise.all(
          skillIds.map(async (id) => {
            const tokenId = BigInt(id);
            const [sale, maxSupply, minted] = await Promise.all([
              publicClient.readContract({
                address: contractAddresses.marketplace,
                abi: marketplaceAbi,
                functionName: "sales",
                args: [tokenId],
              }) as Promise<RawSale>,
              publicClient.readContract({
                address: contractAddresses.collection,
                abi: skillCollectionAbi,
                functionName: "maxSupply",
                args: [tokenId],
              }) as Promise<bigint>,
              publicClient.readContract({
                address: contractAddresses.collection,
                abi: skillCollectionAbi,
                functionName: "totalSupply",
                args: [tokenId],
              }) as Promise<bigint>,
            ]);
            const info: SaleInfo = {
              basePrice: sale.basePrice,
              maxSupply,
              minted,
              active: sale.open,
              lastPurchaseAt: sale.lastPurchaseAt,
              maxPerTx: Number(sale.maxPerTx),
              maxPerWallet: Number(sale.maxPerWallet),
            };
            return [id, info] as const;
          }),
        );
        if (!cancelled) setSales(new Map(entries.filter(([, info]) => info.basePrice > 0n)));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to read marketplace sales");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idsKey stands in for skillIds
  }, [idsKey, reloadToken]);

  return { sales, loading, error, reload };
}
