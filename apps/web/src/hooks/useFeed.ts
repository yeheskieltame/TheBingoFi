"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityEvent, FeedReactionPayload, Stamp } from "@thebingofi/protocol";

import type { UiError } from "@/i18n/errors";
import { ensureIdentity } from "@/lib/identity";
import { getSocket } from "@/lib/socket";

/** Cards per feed:history page (server social/activityStore.ts FEED_PAGE). */
const PAGE = 30;

/**
 * The Clubhouse activity feed over the shared socket: the newest cards, live
 * feed:event / feed:reaction updates, paging, and stamping. Mounted for the
 * whole Clubhouse page (next to usePlaza), so switching tabs never drops the
 * socket.
 */
export function useFeed() {
  const socketRef = useRef(getSocket());
  const [events, setEvents] = useState<readonly ActivityEvent[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<UiError | null>(null);

  useEffect(() => {
    const socket = socketRef.current;
    socket.connect();
    const onEvent = (event: ActivityEvent) =>
      setEvents((prev) => (prev?.some((e) => e.id === event.id) ? prev : [event, ...(prev ?? [])]));
    const onReaction = ({ eventId, reactions }: FeedReactionPayload) =>
      setEvents((prev) => prev?.map((e) => (e.id === eventId ? { ...e, reactions } : e)) ?? prev);
    socket.on("feed:event", onEvent);
    socket.on("feed:reaction", onReaction);
    // Identity first, so the server can mark which cards this player already stamped.
    // feed:history also subscribes this socket to the live cards, so a reconnect asks again.
    const loadFirstPage = () => {
      void ensureIdentity(socket)
        .catch(() => undefined)
        .then(() =>
          socket.emit("feed:history", {}, (res) => {
            if (!res.ok) return setError({ message: res.error, code: res.code });
            setEvents(res.events);
            setHasMore(res.events.length === PAGE);
          }),
        );
    };
    socket.on("connect", loadFirstPage);
    if (socket.connected) loadFirstPage();
    return () => {
      socket.off("feed:event", onEvent);
      socket.off("feed:reaction", onReaction);
      socket.off("connect", loadFirstPage);
    };
  }, []);

  const loadMore = useCallback(() => {
    const oldest = events?.at(-1);
    if (!oldest) return;
    // The id breaks ties, so cards from the same millisecond as `oldest` aren't skipped.
    socketRef.current.emit("feed:history", { before: oldest.at, beforeId: oldest.id }, (res) => {
      if (!res.ok) return setError({ message: res.error, code: res.code });
      setEvents((prev) => [...(prev ?? []), ...res.events.filter((e) => !prev?.some((p) => p.id === e.id))]);
      setHasMore(res.events.length === PAGE);
    });
  }, [events]);

  const react = useCallback((eventId: string, stamp: Stamp) => {
    socketRef.current.emit("feed:react", { eventId, stamp }, (res) => {
      if (!res.ok) return setError({ message: res.error, code: res.code });
      setEvents(
        (prev) => prev?.map((e) => (e.id === eventId ? { ...e, reactions: res.reactions, mine: res.mine } : e)) ?? prev,
      );
    });
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { events, hasMore, error, loadMore, react, clearError };
}
