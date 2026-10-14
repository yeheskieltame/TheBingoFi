"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ActivityEvent,
  ClubDetail,
  ClubGetAckData,
  ClubSummary,
  FeedReactionPayload,
  Stamp,
} from "@thebingofi/protocol";

import type { UiError } from "@/i18n/errors";
import { ensureIdentity } from "@/lib/identity";
import { getSocket } from "@/lib/socket";

/**
 * The Clubhouse's Club tab over the shared socket: this week's Club Battle
 * standings, the player's own club, and whichever club is open (its roster,
 * weekly goal and members' feed cards).
 */
export function useClubs() {
  const socketRef = useRef(getSocket());
  const [standings, setStandings] = useState<readonly ClubSummary[] | null>(null);
  const [mine, setMine] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState<{ club: ClubDetail; events: readonly ActivityEvent[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<UiError | null>(null);

  const refresh = useCallback(() => {
    socketRef.current.emit("club:list", {}, (res) => {
      if (!res.ok) return setError({ message: res.error, code: res.code });
      setStandings(res.clubs);
      setMine(res.mine);
      if (res.mine) {
        socketRef.current.emit("club:get", { clubId: res.mine }, (got) => got.ok && setOpen(got));
      }
    });
  }, []);

  useEffect(() => {
    const socket = socketRef.current;
    socket.connect();
    const onReaction = ({ eventId, reactions }: FeedReactionPayload) =>
      setOpen((prev) =>
        prev ? { ...prev, events: prev.events.map((e) => (e.id === eventId ? { ...e, reactions } : e)) } : prev,
      );
    socket.on("feed:reaction", onReaction);
    void ensureIdentity(socket)
      .catch(() => undefined)
      .then(refresh);
    return () => {
      socket.off("feed:reaction", onReaction);
    };
  }, [refresh]);

  /** Runs a club action whose ack is a club view, and opens that view. */
  const act = useCallback(
    (run: (done: (res: { ok: true } & ClubGetAckData) => void, fail: (err: UiError) => void) => void) => {
      setPending(true);
      setError(null);
      run(
        (res) => {
          setPending(false);
          setOpen({ club: res.club, events: res.events });
          refresh();
        },
        (err) => {
          setPending(false);
          setError(err);
        },
      );
    },
    [refresh],
  );

  const view = useCallback(
    (clubId: string) =>
      act((done, fail) =>
        socketRef.current.emit("club:get", { clubId }, (res) =>
          res.ok ? done(res) : fail({ message: res.error, code: res.code }),
        ),
      ),
    [act],
  );

  const create = useCallback(
    (name: string, tag: string, nickname: string) =>
      act((done, fail) =>
        socketRef.current.emit("club:create", { name, tag, nickname }, (res) =>
          res.ok ? done(res) : fail({ message: res.error, code: res.code }),
        ),
      ),
    [act],
  );

  const join = useCallback(
    (clubId: string, nickname: string) =>
      act((done, fail) =>
        socketRef.current.emit("club:join", { clubId, nickname }, (res) =>
          res.ok ? done(res) : fail({ message: res.error, code: res.code }),
        ),
      ),
    [act],
  );

  const leave = useCallback(() => {
    setPending(true);
    socketRef.current.emit("club:leave", {}, (res) => {
      setPending(false);
      if (!res.ok) return setError({ message: res.error, code: res.code });
      setOpen(null);
      refresh();
    });
  }, [refresh]);

  const react = useCallback((eventId: string, stamp: Stamp) => {
    socketRef.current.emit("feed:react", { eventId, stamp }, (res) => {
      if (!res.ok) return setError({ message: res.error, code: res.code });
      setOpen((prev) =>
        prev
          ? {
              ...prev,
              events: prev.events.map((e) =>
                e.id === eventId ? { ...e, reactions: res.reactions, mine: res.mine } : e,
              ),
            }
          : prev,
      );
    });
  }, []);

  return {
    standings,
    mine,
    open,
    pending,
    error,
    view,
    close: () => setOpen(null),
    create,
    join,
    leave,
    react,
    clearError: () => setError(null),
  };
}
