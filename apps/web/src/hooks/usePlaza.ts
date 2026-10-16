"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type { ErrorCode, PlazaAttachment, PlazaMessage, PlazaSendPayload } from "@thebingofi/protocol";

import type { UiError } from "@/i18n/errors";
import { ensureIdentity } from "@/lib/identity";
import { groupPlazaThreads, type PlazaThread } from "@/lib/plazaThreads";
import { getSocket } from "@/lib/socket";

export interface PlazaState {
  readonly messages: readonly PlazaMessage[];
  /** Last failure as `{ message, code }` - localized at render time by i18n/errors.ts's `errorMessage`, same as hooks/useRoom.ts. */
  readonly error: UiError | null;
  readonly sending: boolean;
}

type Action =
  | { readonly type: "history"; readonly messages: readonly PlazaMessage[] }
  | { readonly type: "message"; readonly message: PlazaMessage }
  | { readonly type: "hidden"; readonly id: string }
  | { readonly type: "error"; readonly message: string; readonly code?: ErrorCode }
  | { readonly type: "clearError" }
  | { readonly type: "sending"; readonly value: boolean };

const initialState: PlazaState = { messages: [], error: null, sending: false };

function reducer(state: PlazaState, action: Action): PlazaState {
  switch (action.type) {
    case "history":
      return { ...state, messages: action.messages };
    case "message":
      return { ...state, messages: [...state.messages, action.message] };
    case "hidden":
      // A hidden post takes its replies with it.
      return { ...state, messages: state.messages.filter((m) => m.id !== action.id && m.replyTo !== action.id) };
    case "error":
      return { ...state, error: { message: action.message, code: action.code }, sending: false };
    case "clearError":
      return { ...state, error: null };
    case "sending":
      return { ...state, sending: action.value };
    default:
      return state;
  }
}

/**
 * Client-side state for /clubhouse (née /plaza; docs/social-growth.mdx "Plaza —
 * Social Space & Showcase", server/API.md's "Plaza chat"): global chat, NOT
 * scoped to a room - works fully guest (no room:create/join/wallet:link
 * needed), same socket.io-client singleton as hooks/useRoom.ts
 * (lib/socket.ts), connected/disconnected on this hook's own mount/unmount
 * since /clubhouse is its own page.
 *
 * `plaza:message` is broadcast to every socket with the Clubhouse open,
 * including the sender (server/API.md), so a sent message simply arrives
 * back through the same listener - no separate optimistic local append
 * needed. `plaza:history` is what opens the Clubhouse for this socket, so it
 * is asked again on every reconnect (a new socket server-side).
 */
export function usePlaza() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const socketRef = useRef(getSocket());

  useEffect(() => {
    const socket = socketRef.current;
    socket.connect();

    socket.on("plaza:message", (message) => dispatch({ type: "message", message }));
    socket.on("plaza:hidden", ({ messageId }) => dispatch({ type: "hidden", id: messageId }));

    // Runs on every (re)connect: a reconnected socket is a new one server-side.
    const open = () => {
      // Best-effort identity handshake (lib/identity.ts) so Plaza
      // participation is attributable to a stable accountId when one exists -
      // fired in parallel with plaza:history below, never blocks chat itself.
      // On failure the server just treats this socket as a fresh anonymous
      // identity (see server/API.md's "Identity" section) - nothing to
      // surface to the user here.
      ensureIdentity(socket).catch(() => {
        // Intentionally ignored - see comment above.
      });
      socket.emit("plaza:history", {}, (res) => {
        if (res.ok) dispatch({ type: "history", messages: res.messages });
      });
    };
    socket.on("connect", open);
    if (socket.connected) open();

    return () => {
      socket.off("plaza:message");
      socket.off("plaza:hidden");
      socket.off("connect", open);
      socket.disconnect();
    };
  }, []);

  /** Sends a post (or, with `replyTo`, a reply); resolves true once the server accepted it, so the composer keeps the draft otherwise. */
  const post = useCallback(
    (payload: PlazaSendPayload) =>
      new Promise<boolean>((resolve) => {
        dispatch({ type: "sending", value: true });
        socketRef.current.emit("plaza:send", payload, (res) => {
          dispatch({ type: "sending", value: false });
          if (!res.ok) dispatch({ type: "error", message: res.error, code: res.code });
          resolve(res.ok);
        });
      }),
    [],
  );

  const send = useCallback(
    (nickname: string, text: string, attachment?: PlazaAttachment) => post({ nickname, text, attachment }),
    [post],
  );

  /**
   * Posts a reply to `parentId` (another message's `id`) via the same
   * `plaza:send`, just with `replyTo` set - the server enforces max depth 1
   * (a reply can't itself be replied to) and that the parent currently
   * exists, surfaced back through the same ack-error path as `send`.
   */
  const reply = useCallback(
    (nickname: string, text: string, parentId: string, attachment?: PlazaAttachment) =>
      post({ nickname, text, attachment, replyTo: parentId }),
    [post],
  );

  /** Reports a message; resolves true once the server took the report. */
  const report = useCallback(
    (messageId: string) =>
      new Promise<boolean>((resolve) => {
        socketRef.current.emit("plaza:report", { messageId }, (res) => {
          if (!res.ok) dispatch({ type: "error", message: res.error, code: res.code });
          resolve(res.ok);
        });
      }),
    [],
  );

  const clearError = useCallback(() => dispatch({ type: "clearError" }), []);

  // Flat history -> X-style threads (lib/plazaThreads.ts), newest post
  // first. Recomputed only when the underlying message list actually
  // changes (history load, a new post/reply arriving).
  const threads: readonly PlazaThread[] = useMemo(() => groupPlazaThreads(state.messages), [state.messages]);

  return { ...state, threads, send, reply, report, clearError };
}
