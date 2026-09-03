"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { JuiceInputs } from "@/lib/juice";
import {
  advanceJuice,
  consumeEvent,
  type IdentifiedJuiceEvent,
  INITIAL_JUICE_QUEUE_STATE,
  type JuiceQueueState,
  soundsFor,
} from "@/lib/juiceQueue";
import { createSfx, type Sfx, type SfxName } from "@/lib/sfx";

/** What /play/match hands to the juice components. `events` only ever holds moments that still owe the player an animation. */
export interface Juice {
  /** Un-consumed events, oldest first (lib/juiceQueue.ts's bounded queue). */
  readonly events: readonly IdentifiedJuiceEvent[];
  /** "I have shown this one" - idempotent, so an animationend plus its fallback timer is safe. */
  readonly consume: (id: number) => void;
  /**
   * Plays one sound RIGHT NOW, for direct user-action feedback only - a
   * button the player just pressed ("Lock board"), the same way `toggleMute`
   * answers its own click below.
   *
   * Never use this for a server-state moment. Those go through `soundsFor`
   * (lib/juiceQueue.ts), which is what makes them exactly-once under
   * StrictMode and re-renders; a component calling this on a state change
   * would re-introduce precisely the double-fire this hook exists to prevent.
   */
  readonly play: (name: SfxName) => void;
  readonly muted: boolean;
  readonly toggleMute: () => void;
}

/**
 * The single subscription point between server state and everything that
 * moves or makes a noise during a match.
 *
 * It holds the previous snapshot and the animation queue in a ref, and calls
 * lib/juiceQueue.ts's `advanceJuice` - the pure diff-and-enqueue step - once
 * per snapshot, so every animation and every sound is a REACTION to a server
 * view the client already received - never a prediction (CLAUDE.md: the
 * server is authoritative). This hook itself is now just a ref read, a call
 * to `advanceJuice`/`consumeEvent`, and a ref write; the once-only contract
 * `advanceJuice` implements is tested directly in juiceQueue.test.ts (Task 2
 * review round 1, I2). Three properties are load-bearing:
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
 *
 * M7 (Task 2 review round 1): this hook only ever sees the FINAL `match` of
 * a React batch. If the socket layer causes two server messages to land in
 * one flush, `advanceJuice` diffs prev straight to the second message's view
 * - calls, marks and lines are set/prefix-diffed so they survive that (every
 * call and mark in between is still present in the final `calledNumbers`/
 * marks), but a `turn_changed`, or a `skill_pending` that appears and
 * vanishes inside that one flush, is invisible: diffJuice only ever compares
 * two endpoints, never an in-between state. Impossible today (the shortest
 * such window, Nullify's, is 15s), but Task 3's `NullifyRing` inherits this
 * assumption.
 */
export function useJuice({ phase, match, myPlayerId, resolutions }: JuiceInputs): Juice {
  const [events, setEvents] = useState<readonly IdentifiedJuiceEvent[]>([]);
  // The single source of truth for "what has already happened" - both the
  // advance effect and `consume` below read it, mutate it synchronously, and
  // write it back, then mirror `.queue` into `events` state to trigger a
  // render. `events` itself is never read back by this hook, only handed out.
  const stateRef = useRef<JuiceQueueState>(INITIAL_JUICE_QUEUE_STATE);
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
    const next: JuiceInputs = { phase, match, myPlayerId, resolutions };
    const { state, fresh } = advanceJuice(stateRef.current, next);
    stateRef.current = state;
    if (fresh.length === 0) return;

    setEvents(state.queue);

    // Sound is fanned out here rather than from the components, so a moment
    // that no component happens to render (or one whose animation is off
    // under reduced motion, or one appendEvents filtered out of the queue
    // entirely - see juiceQueue.ts's RENDERED_KINDS) still sounds exactly
    // once.
    const sfx = sfxRef.current;
    if (sfx) {
      for (const event of fresh) {
        for (const sound of soundsFor(event)) sfx.play(sound);
      }
    }
    // `resolutions` (useRoom's append-only skill:resolved log) is a dependency
    // in its own right: the nullify path broadcasts match:state BEFORE
    // skill:resolved, so the resolution can land in a flush where `match` did
    // not change at all - keyed on `match` alone, the clash would never fire.
  }, [phase, match, myPlayerId, resolutions]);

  const consume = useCallback((id: number) => {
    const next = consumeEvent(stateRef.current.queue, id);
    if (next === stateRef.current.queue) return; // already gone - no second render (idempotent, see consumeEvent's doc comment)
    stateRef.current = { ...stateRef.current, queue: next };
    setEvents(next);
  }, []);

  const play = useCallback((name: SfxName) => {
    sfxRef.current?.play(name);
  }, []);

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

  return useMemo(() => ({ events, consume, play, muted, toggleMute }), [events, consume, play, muted, toggleMute]);
}

function notify(listeners: ReadonlySet<() => void>): void {
  for (const listener of listeners) listener();
}
