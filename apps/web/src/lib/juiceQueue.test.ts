import assert from "node:assert/strict";
import { test } from "node:test";

import type { JuiceEvent } from "./juice.ts";
import {
  appendEvents,
  consumeEvent,
  eventsOfKind,
  FIRST_JUICE_EVENT_ID,
  type IdentifiedJuiceEvent,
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
