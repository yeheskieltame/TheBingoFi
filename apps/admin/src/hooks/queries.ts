"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminFlagStatus, AdminMetricsDays } from "@thebingofi/protocol";

import { adminApi } from "@/lib/adminClient";

/** A cursor-paginated list; `getNextPageParam` returns null on the last page. */
function useCursorList<T extends { readonly nextCursor: string | null }>(
  queryKey: readonly unknown[],
  fetchPage: (cursor: string | null) => Promise<T>,
) {
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export const useOverview = () =>
  useQuery({ queryKey: ["overview"], queryFn: () => adminApi.overview(), refetchInterval: 60_000 });

export const usePlayers = (q: string) => useCursorList(["players", q], (cursor) => adminApi.players({ q, cursor }));

export const usePlayer = (id: string) => useQuery({ queryKey: ["player", id], queryFn: () => adminApi.player(id) });

export const useMatches = (account: string) =>
  useCursorList(["matches", account], (cursor) => adminApi.matches({ account, cursor }));

export const useFlags = (status: AdminFlagStatus) =>
  useCursorList(["flags", status], (cursor) => adminApi.flags({ status, cursor }));

export const usePlaza = () => useCursorList(["plaza"], (cursor) => adminApi.plaza({ cursor }));

export const useClubs = () => useQuery({ queryKey: ["clubs"], queryFn: () => adminApi.clubs() });

export const useSeasons = () => useQuery({ queryKey: ["seasons"], queryFn: () => adminApi.seasons() });

export const useAudit = () => useCursorList(["audit"], (cursor) => adminApi.audit({ cursor }));

export const useAdmins = () => useQuery({ queryKey: ["admins"], queryFn: () => adminApi.admins() });

export const useQuests = () => useQuery({ queryKey: ["quests"], queryFn: () => adminApi.quests() });

export const useReferrals = () => useQuery({ queryKey: ["referrals"], queryFn: () => adminApi.referrals() });

export const useSkillMeta = () => useQuery({ queryKey: ["skill-meta"], queryFn: () => adminApi.skillMeta() });

export const usePointsOverview = () =>
  useQuery({ queryKey: ["points-overview"], queryFn: () => adminApi.pointsOverview(), refetchInterval: 60_000 });

export const useMetrics = (days: AdminMetricsDays) =>
  useQuery({ queryKey: ["metrics", days], queryFn: () => adminApi.metrics(days) });

export const useExclusions = () => useQuery({ queryKey: ["exclusions"], queryFn: () => adminApi.exclusions() });

export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: () => adminApi.settings() });

export const useAnnouncement = () => useQuery({ queryKey: ["announcement"], queryFn: () => adminApi.announcement() });

/** A write. Every write changes something (and the audit log), so success refetches what is on screen. */
export function useAdminMutation<TVars, TData = unknown>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
