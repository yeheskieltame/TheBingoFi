"use client";

import { useEffect, useState } from "react";

import { getPublicProfile, type PublicProfileResponse } from "@/lib/api";

/**
 * Another player's public stats for /profile/<address>. `profile` stays null
 * while loading and when the wallet never played (NOT_FOUND) or the request
 * failed - the page still shows the on-chain collection either way.
 */
export function usePublicProfile(address: string) {
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void getPublicProfile(address).then((res) => {
      if (cancelled) return;
      setProfile(res.ok ? res.data : null);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [address]);

  return { profile, loading };
}
