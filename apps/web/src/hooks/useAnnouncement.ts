"use client";

import { useCallback, useEffect, useState } from "react";
import type { AnnouncementView } from "@thebingofi/protocol";

import { getAnnouncement } from "@/lib/api";
import { getDismissedAnnouncement, setDismissedAnnouncement } from "@/lib/storage";

/** The active game announcement unless this browser already closed it. */
export function useAnnouncement() {
  const [announcement, setAnnouncement] = useState<AnnouncementView | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getAnnouncement().then((res) => {
      if (cancelled || !res.ok || !res.data.announcement) return;
      if (res.data.announcement.id !== getDismissedAnnouncement()) setAnnouncement(res.data.announcement);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const dismiss = useCallback(() => {
    if (announcement) setDismissedAnnouncement(announcement.id);
    setAnnouncement(null);
  }, [announcement]);

  return { announcement, dismiss };
}
