import type { JuiceEvent } from "./juice.ts";
import type { SfxName } from "./sfx.ts";

/**
 * The bookkeeping between lib/juice.ts (pure diff) and hooks/useJuice.ts (the
 * subscription): identity for each event, a bounded queue of the ones that
 * still owe the player an animation, and the event -> sound mapping.
 *
 * Pure and DOM-free on purpose - "did this event already fire?" is the one
 * thing an effect running twice (React StrictMode) must never get wrong, so
 * the rule lives here where a test can pin it instead of inside a hook.
 */

/** A juice event plus the identity every consumer de-duplicates on. */
export interface IdentifiedJuiceEvent {
  readonly id: number;
  readonly event: JuiceEvent;
}

/**
 * How many un-consumed events the queue keeps. Only kinds that a component
 * actually renders are ever consumed (`number_called`, `cells_marked`,
 * `lines_completed` today), so the rest pile up until this cap evicts them -
 * oldest first, which is exactly the harmless direction: one server snapshot
 * produces a handful of events, so a live event would have to survive 32
 * newer ones inside its own ~500ms animation to be dropped.
 */
export const JUICE_QUEUE_LIMIT = 32;

/** The first id `withEventIds` hands out; 0 stays free as "no event". */
export const FIRST_JUICE_EVENT_ID = 1;

/**
 * Labels a batch of events with consecutive ids starting at `nextId`, and
 * returns the id the NEXT batch must start from. Ids are monotonic for the
 * lifetime of the hook and never reused, so "have I shown this one?" is a
 * number comparison rather than a guess based on array position or content
 * (two identical `cells_marked` events are two different moments).
 */
export function withEventIds(
  events: readonly JuiceEvent[],
  nextId: number,
): { readonly entries: readonly IdentifiedJuiceEvent[]; readonly nextId: number } {
  const entries = events.map((event, offset) => ({ id: nextId + offset, event }));
  return { entries, nextId: nextId + events.length };
}

/** Appends a batch and trims the oldest overflow (see JUICE_QUEUE_LIMIT). Returns the same array when there is nothing to append. */
export function appendEvents(
  queue: readonly IdentifiedJuiceEvent[],
  entries: readonly IdentifiedJuiceEvent[],
  limit: number = JUICE_QUEUE_LIMIT,
): readonly IdentifiedJuiceEvent[] {
  if (entries.length === 0) return queue;
  const next = [...queue, ...entries];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/**
 * Drops one event by id. Returns the SAME array reference when the id is not
 * in the queue, so a component that reports "done" twice (an `animationend`
 * plus its reduced-motion fallback timer) causes no second state update and
 * no second render.
 */
export function consumeEvent(queue: readonly IdentifiedJuiceEvent[], id: number): readonly IdentifiedJuiceEvent[] {
  const next = queue.filter((entry) => entry.id !== id);
  return next.length === queue.length ? queue : next;
}

/** Every entry of `kind`, oldest first - the shape each juice component renders from. */
export function eventsOfKind<K extends JuiceEvent["kind"]>(
  queue: readonly IdentifiedJuiceEvent[],
  kind: K,
): readonly { readonly id: number; readonly event: Extract<JuiceEvent, { kind: K }> }[] {
  return queue.filter(
    (entry): entry is { id: number; event: Extract<JuiceEvent, { kind: K }> } => entry.event.kind === kind,
  );
}

/**
 * Which sounds one event plays (lib/sfx.ts's palette), in order.
 *
 * The Phase 8 plan's mapping, and why each one is keyed where it is:
 *  - `call` on every `number_called`: a number being announced to the room is
 *    audible whoever called it - the tick is the room's metronome, not "my"
 *    feedback.
 *  - `daub` on `cells_marked`: that event only ever lists cells on MY board,
 *    so the thock is by construction the sound of my own board changing. One
 *    thock per event, not per cell - a Double Call that marks two cells is one
 *    moment, and five overlapping thumps would just be noise.
 *  - `letter` only when `lines_completed` actually moves the count (`to >
 *    from`): a Cell Swap can complete one line while breaking another, and
 *    that snapshot gets its sweep but no chime, because no BINGO letter lit
 *    up. The chime must agree with what the player can see.
 *
 * `clash` (Task 3) comes from useRoom's `skillResolutions`, not from here -
 * a MatchView cannot tell a Nullify from a skill that simply resolved (see
 * lib/juice.ts's note on `skill_resolved.nullified`). `win`/`lose` (Task 4)
 * belong to the result sequence.
 */
export function soundsFor(event: JuiceEvent): readonly SfxName[] {
  switch (event.kind) {
    case "number_called":
      return ["call"];
    case "cells_marked":
      return ["daub"];
    case "lines_completed":
      return event.to > event.from ? ["letter"] : [];
    default:
      return [];
  }
}
