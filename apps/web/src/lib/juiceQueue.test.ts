import assert from "node:assert/strict";
import { test } from "node:test";

import type { MatchView } from "@thebingofi/protocol";

import type { JuiceEvent, JuiceInputs } from "./juice.ts";
import {
  advanceJuice,
  appendEvents,
  consumeEvent,
  eventsOfKind,
  FIRST_JUICE_EVENT_ID,
  type IdentifiedJuiceEvent,
  INITIAL_JUICE_QUEUE_STATE,
  JUICE_QUEUE_LIMIT,
  soundsFor,
  withEventIds,
} from "./juiceQueue.ts";

const called = (value: number): JuiceEvent => ({ kind: "number_called", value, cellIndex: value - 1, byMe: true });
const marked = (...indexes: number[]): JuiceEvent => ({ kind: "cells_marked", indexes });
const lines = (from: number, to: number, lineIndexes: number[] = [0]): JuiceEvent => ({
  kind: "lines_completed",
  from,
  to,
  lineIndexes,
});
const turnChanged = (playerId: string): JuiceEvent => ({ kind: "turn_changed", playerId, isMe: true });

/** Minimal MatchView fixture, mirroring lib/juice.test.ts's local helper. */
function match(over: Partial<MatchView> = {}): MatchView {
  return {
    code: "ABCD",
    status: "in_progress",
    calledNumbers: [],
    currentTurnPlayerId: "me",
    players: [
      { playerId: "me", nickname: "Me", connected: true, lineCount: 0, isBot: false },
      { playerId: "foe", nickname: "Foe", connected: true, lineCount: 0, isBot: false },
    ],
    ...over,
  };
}

/** Minimal JuiceInputs fixture, mirroring lib/juice.test.ts's local helper. */
function inputs(over: Partial<JuiceInputs> = {}): JuiceInputs {
  return { phase: "playing", match: match(), myPlayerId: "me", ...over };
}

test("withEventIds labels a batch with consecutive ids and reports the next free one", () => {
  const { entries, nextId } = withEventIds([called(7), marked(6)], FIRST_JUICE_EVENT_ID);
  assert.deepEqual(
    entries.map((entry) => entry.id),
    [1, 2],
  );
  assert.equal(nextId, 3);
  assert.deepEqual(entries[0]?.event, called(7));
});

test("withEventIds never reuses an id across batches", () => {
  const first = withEventIds([called(1)], FIRST_JUICE_EVENT_ID);
  const second = withEventIds([called(2), called(3)], first.nextId);
  assert.deepEqual(
    second.entries.map((entry) => entry.id),
    [2, 3],
  );
  assert.equal(second.nextId, 4);
});

test("withEventIds on an empty batch consumes no id", () => {
  const { entries, nextId } = withEventIds([], 9);
  assert.deepEqual(entries, []);
  assert.equal(nextId, 9);
});

test("appendEvents keeps the queue in arrival order", () => {
  const a = withEventIds([called(1)], 1);
  const b = withEventIds([called(2)], a.nextId);
  const queue = appendEvents(appendEvents([], a.entries), b.entries);
  assert.deepEqual(
    queue.map((entry) => entry.id),
    [1, 2],
  );
});

test("appendEvents returns the same array when there is nothing to append", () => {
  const queue = appendEvents([], withEventIds([called(1)], 1).entries);
  assert.equal(appendEvents(queue, []), queue);
});

test("appendEvents evicts the OLDEST events once the limit is reached", () => {
  const many = withEventIds(
    Array.from({ length: JUICE_QUEUE_LIMIT + 3 }, (_, i) => called(i + 1)),
    1,
  );
  const queue = appendEvents([], many.entries);
  assert.equal(queue.length, JUICE_QUEUE_LIMIT);
  assert.equal(queue[0]?.id, 4);
  assert.equal(queue[queue.length - 1]?.id, JUICE_QUEUE_LIMIT + 3);
});

test("appendEvents respects a custom limit, not just the JUICE_QUEUE_LIMIT default", () => {
  const batch = withEventIds([called(1), called(2), called(3)], 1);
  const queue = appendEvents([], batch.entries, 2);
  assert.deepEqual(
    queue.map((entry) => entry.id),
    [2, 3],
  );
});

test("appendEvents drops kinds no component renders (I3) - turn_changed never enters the queue", () => {
  const batch = withEventIds([called(1), turnChanged("foe"), marked(0)], 1);
  const queue = appendEvents([], batch.entries);
  // Ids are NOT renumbered - the survivors keep the ids withEventIds handed
  // the whole batch, so "have I shown this one" stays a plain number
  // comparison even with a filtered kind in between.
  assert.deepEqual(
    queue.map((entry) => ({ id: entry.id, kind: entry.event.kind })),
    [
      { id: 1, kind: "number_called" },
      { id: 3, kind: "cells_marked" },
    ],
  );
});

test("appendEvents returns the SAME array when every entry in the batch is a kind no component renders", () => {
  const queue = appendEvents([], withEventIds([called(1)], 1).entries);
  const batch = withEventIds([turnChanged("foe")], 2);
  assert.equal(appendEvents(queue, batch.entries), queue);
});

test("consumeEvent drops exactly one event by id", () => {
  const queue = appendEvents([], withEventIds([called(1), called(2)], 1).entries);
  const left = consumeEvent(queue, 1);
  assert.deepEqual(
    left.map((entry) => entry.id),
    [2],
  );
});

test("consumeEvent returns the SAME array for an id that is already gone (no second render)", () => {
  const queue = appendEvents([], withEventIds([called(1)], 1).entries);
  const once = consumeEvent(queue, 1);
  assert.equal(consumeEvent(once, 1), once);
});

test("eventsOfKind narrows to one kind, oldest first", () => {
  const queue: readonly IdentifiedJuiceEvent[] = appendEvents(
    [],
    withEventIds([called(1), marked(0), called(2), lines(0, 1)], 1).entries,
  );
  const calls = eventsOfKind(queue, "number_called");
  assert.deepEqual(
    calls.map((entry) => entry.event.value),
    [1, 2],
  );
  assert.deepEqual(
    eventsOfKind(queue, "cells_marked").map((entry) => entry.event.indexes),
    [[0]],
  );
});

test("eventsOfKind returns [] for an empty queue and for a kind nothing in the queue matches", () => {
  assert.deepEqual(eventsOfKind([], "number_called"), []);
  const queue = appendEvents([], withEventIds([called(1), called(2)], 1).entries);
  assert.deepEqual(eventsOfKind(queue, "lines_completed"), []);
});

test("soundsFor: a call ticks, my cells thock, a real new letter chimes", () => {
  assert.deepEqual(soundsFor(called(12)), ["call"]);
  assert.deepEqual(soundsFor(marked(3, 4)), ["daub"]);
  assert.deepEqual(soundsFor(lines(1, 2)), ["letter"]);
});

test("soundsFor: a call I did not make still ticks (the room heard it)", () => {
  assert.deepEqual(soundsFor({ kind: "number_called", value: 5, cellIndex: null, byMe: false }), ["call"]);
});

test("soundsFor: one thock per cells_marked event, however many cells it carries", () => {
  assert.deepEqual(soundsFor(marked(0, 1, 2, 3, 4)), ["daub"]);
});

test("soundsFor: a swap that completes one line and breaks another sweeps but does not chime", () => {
  assert.deepEqual(soundsFor(lines(1, 1, [5])), []);
});

test("soundsFor: the kinds Tasks 3 and 4 own are silent here", () => {
  const silent: readonly JuiceEvent[] = [
    { kind: "phase_changed", from: "draft", to: "playing" },
    { kind: "turn_changed", playerId: "p1", isMe: true },
    { kind: "skill_pending", effectType: "WILD_DAUB", byMe: false, awaitingMe: true },
    { kind: "skill_resolved", nullified: false },
    { kind: "match_won", winnerId: "p1", isMe: true },
  ];
  for (const event of silent) assert.deepEqual(soundsFor(event), [], `${event.kind} should be silent in Task 2`);
});

/*
 * advanceJuice (Task 2 review round 1, I2) - the pure step useJuice.ts now
 * wraps. These pin the once-only contract directly instead of only arguing
 * it from React StrictMode semantics.
 */

test("advanceJuice: a first snapshot's phase_changed is fresh but never enters the render queue (I3)", () => {
  const next = inputs({ phase: "playing" });
  const result = advanceJuice(INITIAL_JUICE_QUEUE_STATE, next);

  assert.deepEqual(
    result.fresh.map((event) => event.kind),
    ["phase_changed"],
  );
  // Same [] reference - appendEvents filtered the only produced event out,
  // so there was nothing to append.
  assert.equal(result.state.queue, INITIAL_JUICE_QUEUE_STATE.queue);
  assert.equal(result.state.previous, next);
});

test("advanceJuice: a call is fresh AND lands in the render queue with a stamped id", () => {
  const prev = inputs({ match: match({ calledNumbers: [] }) });
  const next = inputs({ match: match({ calledNumbers: [7] }) });
  const state0 = { ...INITIAL_JUICE_QUEUE_STATE, previous: prev };

  const result = advanceJuice(state0, next);

  assert.deepEqual(
    result.fresh.map((event) => event.kind),
    ["number_called"],
  );
  assert.equal(result.state.queue.length, 1);
  assert.equal(result.state.queue[0]?.id, FIRST_JUICE_EVENT_ID);
  assert.equal(result.state.nextId, FIRST_JUICE_EVENT_ID + 1);
});

test("advanceJuice: calling it twice with the IDENTICAL next (React StrictMode's double-invoke) fires only once", () => {
  const prev = inputs({ match: match({ calledNumbers: [] }) });
  const next = inputs({ match: match({ calledNumbers: [7] }) });
  const state0 = { ...INITIAL_JUICE_QUEUE_STATE, previous: prev };

  // Mirrors StrictMode's simulated remount: effect[diff] runs, then runs
  // again against the SAME `next` before anything else has changed.
  const first = advanceJuice(state0, next);
  const second = advanceJuice(first.state, next);

  assert.equal(first.fresh.length, 1);
  assert.deepEqual(second.fresh, []); // diffed against itself - nothing new
  assert.equal(second.state.queue, first.state.queue); // same reference - no second append
  assert.equal(second.state.nextId, first.state.nextId); // no id consumed a second time
});

test("advanceJuice: a re-render between diff and consume loses nothing and duplicates nothing", () => {
  // Threads the same three-step shape useJuice.ts's stateRef does by hand:
  // advance, a re-render that touches nothing, consume, advance again.
  const prev = inputs({ match: match({ calledNumbers: [] }) });
  const mid = inputs({ match: match({ calledNumbers: [7] }) });
  const afterDiff = advanceJuice({ ...INITIAL_JUICE_QUEUE_STATE, previous: prev }, mid);
  assert.equal(afterDiff.state.queue.length, 1);
  const consumedId = afterDiff.state.queue[0]!.id;

  // A re-render happens here - re-reading the same state must see the same thing.
  assert.equal(afterDiff.state.queue.length, 1);

  const stateAfterConsume = { ...afterDiff.state, queue: consumeEvent(afterDiff.state.queue, consumedId) };
  assert.deepEqual(stateAfterConsume.queue, []);

  const next = inputs({ match: match({ calledNumbers: [7, 13] }) });
  const final = advanceJuice(stateAfterConsume, next);

  assert.deepEqual(
    final.fresh.map((event) => event.kind),
    ["number_called"],
  );
  assert.equal(final.state.queue.length, 1); // the consumed call was not resurrected
  assert.equal(final.state.queue[0]?.id, consumedId + 1); // ids keep advancing, none reused
});

test("advanceJuice: unmount/remount (a fresh INITIAL_JUICE_QUEUE_STATE) treats the next snapshot as a first sighting", () => {
  const midMatchJoin = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5] }) });

  const result = advanceJuice(INITIAL_JUICE_QUEUE_STATE, midMatchJoin);

  // No "5 calls at once" replay on remount - only phase_changed, the same
  // rule diffJuice(null, next) already applies to a genuine first mount.
  assert.deepEqual(
    result.fresh.map((event) => event.kind),
    ["phase_changed"],
  );
  assert.deepEqual(result.state.queue, []);
});
