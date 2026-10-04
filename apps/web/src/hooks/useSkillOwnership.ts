"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Address } from "viem";

import { contractAddresses, publicClient, skillCollectionAbi } from "@/lib/chain";

/** Prefix of every ownership query. Invalidating it refreshes every reader (useBuySkill does after a purchase). */
export const SKILL_OWNERSHIP_QUERY_KEY = ["skill-ownership"] as const;

const EMPTY: ReadonlyMap<number, bigint> = new Map();

/**
 * Reads SkillCollection.balanceOfBatch(owner, skillIds) - the on-chain
 * ownership check the FE needs for both the /play/match standard-mode loadout
 * picker (which skills can I even pick) and /market ("you own N"). Returns
 * a skillId -> balance map; skills with balance 0 are simply absent-safe
 * (use `balances.get(id) ?? 0n`).
 *
 * A react-query read: every reader of the same owner + ids shares one request,
 * it refetches when the tab regains focus (a purchase made in another tab),
 * and useBuySkill invalidates it after a confirmed purchase.
 *
 * No-ops (empty map) when `owner` or `skillIds` is empty - e.g. wallet not
 * connected yet, or catalog still loading.
 */
export function useSkillOwnership(owner: Address | undefined, skillIds: readonly number[]) {
  const idsKey = skillIds.join(",");
  const enabled = owner !== undefined && skillIds.length > 0;

  const query = useQuery({
    queryKey: [...SKILL_OWNERSHIP_QUERY_KEY, owner, idsKey],
    enabled,
    retry: 1,
    queryFn: async (): Promise<ReadonlyMap<number, bigint>> => {
      if (!owner) return EMPTY;
      const raw = (await publicClient.readContract({
        address: contractAddresses.collection,
        abi: skillCollectionAbi,
        functionName: "balanceOfBatch",
        args: [skillIds.map(() => owner), skillIds.map((id) => BigInt(id))],
      })) as readonly bigint[];
      const next = new Map<number, bigint>();
      skillIds.forEach((id, index) => next.set(id, raw[index] ?? 0n));
      return next;
    },
  });

  const { refetch } = query;
  const reload = useCallback(() => {
    if (enabled) void refetch();
  }, [enabled, refetch]);

  return {
    balances: enabled ? (query.data ?? EMPTY) : EMPTY,
    /** True only until the first read lands, not on background refetches. */
    loading: enabled && query.isPending,
    error: enabled && query.error ? query.error.message : null,
    reload,
  };
}
