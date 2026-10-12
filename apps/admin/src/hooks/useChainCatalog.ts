"use client";

import { useQuery } from "@tanstack/react-query";
import {
  decodeEffectType,
  getDeployment,
  marketplaceAbi,
  skillCollectionAbi,
  skillRegistryAbi,
} from "@thebingofi/chain";
import { usePublicClient } from "wagmi";

import { giwaSepolia } from "@/lib/chain";

export const deployment = getDeployment(giwaSepolia.id);

/** One token id as the chain sees it. */
export interface ChainSkill {
  readonly id: number;
  readonly effectType: string;
  readonly kind: number;
  readonly charges: number;
  readonly maxPerLoadout: number;
  readonly rarity: number;
  readonly active: boolean;
  readonly maxSupply: bigint;
  readonly minted: bigint;
  readonly soulbound: boolean;
  /** Current dynamic price in wei; null without an open sale. */
  readonly price: bigint | null;
  readonly basePrice: bigint;
}

/** The whole on-chain catalog: registry definitions, supply and sale state, read straight from GIWA. */
export function useChainCatalog() {
  const client = usePublicClient();
  return useQuery({
    queryKey: ["chain-catalog"],
    enabled: client !== undefined,
    staleTime: 30_000,
    queryFn: async (): Promise<ChainSkill[]> => {
      const { SkillRegistry, SkillCollection, Marketplace } = deployment.contracts;
      const next = await client!.readContract({
        address: SkillRegistry,
        abi: skillRegistryAbi,
        functionName: "nextSkillId",
      });
      const ids = Array.from({ length: Math.max(0, Number(next) - 1) }, (_, i) => BigInt(i + 1));
      return Promise.all(
        ids.map(async (id): Promise<ChainSkill> => {
          const [def, maxSupply, minted, soulbound, sale] = await Promise.all([
            client!.readContract({
              address: SkillRegistry,
              abi: skillRegistryAbi,
              functionName: "getSkill",
              args: [id],
            }),
            client!.readContract({
              address: SkillCollection,
              abi: skillCollectionAbi,
              functionName: "maxSupply",
              args: [id],
            }),
            client!.readContract({
              address: SkillCollection,
              abi: skillCollectionAbi,
              functionName: "totalSupply",
              args: [id],
            }),
            client!.readContract({
              address: SkillCollection,
              abi: skillCollectionAbi,
              functionName: "soulbound",
              args: [id],
            }),
            client!.readContract({ address: Marketplace, abi: marketplaceAbi, functionName: "sales", args: [id] }),
          ]);
          const { basePrice, open } = sale;
          const price =
            open && basePrice > 0n
              ? await client!.readContract({
                  address: Marketplace,
                  abi: marketplaceAbi,
                  functionName: "priceOf",
                  args: [id],
                })
              : null;
          return {
            id: Number(id),
            effectType: decodeEffectType(def.effectType),
            kind: def.kind,
            charges: def.charges,
            maxPerLoadout: def.maxPerLoadout,
            rarity: def.rarity,
            active: def.active,
            maxSupply,
            minted,
            soulbound,
            price,
            basePrice,
          };
        }),
      );
    },
  });
}
