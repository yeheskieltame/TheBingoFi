"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { diffJuice, type JuiceInputs } from "@/lib/juice";
import {
  appendEvents,
  consumeEvent,
  FIRST_JUICE_EVENT_ID,
  type IdentifiedJuiceEvent,
  soundsFor,
  withEventIds,
} from "@/lib/juiceQueue";
import { createSfx, type Sfx } from "@/lib/sfx";

/** What /play hands to the juice components. `events` only ever holds moments that still owe the player an animation. */
export interface Juice {
  /** Un-consumed events, oldest first (lib/juiceQueue.ts's bounded queue). */
  readonly events: readonly IdentifiedJuiceEvent[];
  /** "I have shown this one" - idempotent, so an animationend plus its fallback timer is safe. */
  readonly consume: (id: number) => void;
  readonly muted: boolean;
  readonly toggleMute: () => void;
}

/**
 * The single subscription point between server state and everything that
 * moves or makes a noise during a match.
 *
 * It holds the previous snapshot in a ref and runs lib/juice.ts's pure diff
 * once per snapshot, so every animation and every sound is a REACTION to a
 * server view the client already received - never a prediction (CLAUDE.md:
 * the server is authoritative). Three properties are load-bearing:
 *
 *  - **Exactly once per event.** The diff runs inside an effect keyed on the
 *    view itself, and the previous snapshot lives in a ref that survives
 *    React StrictMode's double-invoke: the second run of the same effect
 *    diffs the snapshot against itself and produces nothing, so no cell
 *    daubs twice and no sound plays twice in development.
 *  - **Stable identity.** Ids are monotonic (lib/juiceQueue.ts), so a
 *    component can render one DOM node per event and drop it when it is
 *    done, without ever confusing two identical moments.
 *  - **One sfx instance, owned here.** It is created lazily on the client
 *    (never during SSR, and the AudioContext inside it still waits for the
 *    first user gesture - see lib/sfx.ts), and the mute button talks to it
 *    through this hook.
 */
export function useJuice({ phase, match, myPlayerId }: JuiceInputs): Juice {
  const [events, setEvents] = useState<readonly IdentifiedJuiceEvent[]>([]);
  const previousRef = useRef<JuiceInputs | null>(null);
  const nextIdRef = useRef(FIRST_JUICE_EVENT_ID);
  const sfxRef = useRef<Sfx | null>(null);
  const listenersRef = useRef<Set<() => void>>(new Set());

  const subscribeMuted = useCallback((onStoreChange: () => void) => {
    const listeners = listenersRef.current;
    listeners.add(onStoreChange);
    return () => {
      listeners.delete(onStoreChange);
    };
  }, []);

  /**
   * The sfx handle is an external store, read rather than mirrored into
   * state: its mute preference comes from localStorage, which does not exist
   * while the page is rendered on the server. The server snapshot is
   * therefore "not muted" (the default), and the real preference arrives with
   * the instance itself in the effect below.
   */
  const muted = useSyncExternalStore(
    subscribeMuted,
    () => sfxRef.current?.muted() ?? false,
    () => false,
  );

  useEffect(() => {
    // Captured once: the cleanup must notify the same set this run subscribed
    // through, not whatever the ref happens to hold later.
    const listeners = listenersRef.current;
    const sfx = createSfx();
    sfxRef.current = sfx;
    notify(listeners);
    return () => {
      sfx.dispose();
      sfxRef.current = null;
      notify(listeners);
    };
  }, []);

  useEffect(() => {
    const next: JuiceInputs = { phase, match, myPlayerId };
    const produced = diffJuice(previousRef.current, next);
    previousRef.current = next;
    if (produced.length === 0) return;

    const { entries, nextId } = withEventIds(produced, nextIdRef.current);
    nextIdRef.current = nextId;
    setEvents((queue) => appendEvents(queue, entries));

    // Sound is fanned out here rather than from the components, so a moment
    // that no component happens to render (or one whose animation is off
    // under reduced motion) still sounds exactly once.
    const sfx = sfxRef.current;
    if (sfx) {
      for (const event of produced) {
        for (const sound of soundsFor(event)) sfx.play(sound);
      }
    }
  }, [phase, match, myPlayerId]);

  const consume = useCallback((id: number) => setEvents((queue) => consumeEvent(queue, id)), []);

  const toggleMute = useCallback(() => {
    const sfx = sfxRef.current;
    if (!sfx) return;
    const next = !sfx.muted();
    sfx.setMuted(next);
    notify(listenersRef.current);
    // Turning sound back ON answers with the tick it just re-enabled - the
    // click is also the user gesture that lets the AudioContext open, so this
    // is the first moment anything can actually be heard.
    if (!next) sfx.play("call");
  }, []);

  return useMemo(() => ({ events, consume, muted, toggleMute }), [events, consume, muted, toggleMute]);
}

function notify(listeners: ReadonlySet<() => void>): void {
  for (const listener of listeners) listener();
}
