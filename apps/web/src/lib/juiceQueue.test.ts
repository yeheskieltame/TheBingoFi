import assert from "node:assert/strict";
import { test } from "node:test";

import type { MatchView } from "@thebingofi/protocol";

import type { JuiceEvent, JuiceInputs } from "./juice.ts";
import {
  advanceJuice,
  appendEvents,
  consumeEvent,
  dropFinishedEvents,
  dropInMatchEvents,
  eventsOfKind,
  FIRST_JUICE_EVENT_ID,
  type IdentifiedJuiceEvent,
  INITIAL_JUICE_QUEUE_STATE,
  JUICE_QUEUE_LIMIT,
  leavesFinishedPhase,
  leavesPlayingPhase,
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
const skillPending = (byMe: boolean, effectType = "WILD_DAUB"): JuiceEvent => ({
  kind: "skill_pending",
  effectType,
  playerId: byMe ? "me" : "foe",
  byMe,
  awaitingMe: !byMe,
});
const won = (isMe: boolean): JuiceEvent => ({ kind: "match_won", winnerId: isMe ? "me" : "foe", isMe });
/** Board where cell i holds number i+1, so a called value's cell index is always value - 1. */
const BOARD: readonly number[] = Array.from({ length: 25 }, (_, index) => index + 1);
const skillResolved = (nullified: boolean, byMe = true): JuiceEvent => ({
  kind: "skill_resolved",
  effectType: "WILD_DAUB",
  playerId: byMe ? "me" : "foe",
  byMe,
  nullified,
});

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
  return { phase: "playing", match: match(), myPlayerId: "me", resolutions: [], ...over };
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

test("soundsFor: my own card landing thocks, an opponent's is silent", () => {
  assert.deepEqual(soundsFor(skillPending(true)), ["daub"]);
  // The amber banner already pulses for a skill I have to answer; a sound I
  // cannot act on would just be noise.
  assert.deepEqual(soundsFor(skillPending(false)), []);
});

test("soundsFor: only a NULLIFIED resolution clashes", () => {
  assert.deepEqual(soundsFor(skillResolved(true)), ["clash"]);
  assert.deepEqual(soundsFor(skillResolved(false)), []);
  // Whose skill it was makes no difference - the clash is the sound of the
  // card being smashed, not of who smashed it.
  assert.deepEqual(soundsFor(skillResolved(true, false)), ["clash"]);
});

test("soundsFor: my win arpeggios, someone else's win is my lose note", () => {
  assert.deepEqual(soundsFor({ kind: "match_won", winnerId: "me", isMe: true }), ["win"]);
  assert.deepEqual(soundsFor({ kind: "match_won", winnerId: "foe", isMe: false }), ["lose"]);
});

test("soundsFor: the view-derived kinds stay silent - they have no moment of their own", () => {
  const silent: readonly JuiceEvent[] = [
    { kind: "phase_changed", from: "draft", to: "playing" },
    { kind: "turn_changed", playerId: "p1", isMe: true },
  ];
  for (const event of silent) assert.deepEqual(soundsFor(event), [], `${event.kind} has no sound`);
});

test("appendEvents lets the skill kinds through, now that SkillCastCard renders them (Task 3)", () => {
  // The other half of RENDERED_KINDS' contract: a kind is only allowed into
  // the queue in the same change that gives it a consumer to retire it.
  const batch = withEventIds([skillPending(true), turnChanged("foe"), skillResolved(true)], 1);
  assert.deepEqual(
    appendEvents([], batch.entries).map((entry) => ({ id: entry.id, kind: entry.event.kind })),
    [
      { id: 1, kind: "skill_pending" },
      { id: 3, kind: "skill_resolved" },
    ],
  );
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

test("appendEvents lets match_won through, now that MatchResult renders it (Task 4)", () => {
  // The other half of RENDERED_KINDS' contract, again: the kind was admitted
  // in the same change that gave it a consumer to retire it.
  const batch = withEventIds([turnChanged("foe"), won(true)], 1);
  assert.deepEqual(
    appendEvents([], batch.entries).map((entry) => ({ id: entry.id, kind: entry.event.kind })),
    [{ id: 2, kind: "match_won" }],
  );
});

/*
 * M4 (Task 3 review, parked for Task 4): the board's own events must not
 * outlive the board.
 */

test("leavesPlayingPhase: only a phase change AWAY from playing is a boundary", () => {
  assert.equal(leavesPlayingPhase([{ kind: "phase_changed", from: "playing", to: "finished" }]), true);
  assert.equal(leavesPlayingPhase([{ kind: "phase_changed", from: "playing", to: "lobby" }]), true);
  assert.equal(leavesPlayingPhase([{ kind: "phase_changed", from: "draft", to: "playing" }]), false);
  assert.equal(leavesPlayingPhase([called(7), marked(6)]), false);
});

test("dropInMatchEvents keeps match_won and returns the SAME array when there is nothing to drop", () => {
  const { entries } = withEventIds([called(7), skillPending(true), won(true)], 1);
  assert.deepEqual(
    dropInMatchEvents(entries).map((entry) => entry.event.kind),
    ["match_won"],
  );

  const nothingToDrop = withEventIds([won(true)], 1).entries;
  assert.equal(dropInMatchEvents(nothingToDrop), nothingToDrop);
});

test("advanceJuice: leaving the playing phase clears the board's stale events but keeps the win", () => {
  // A real end-of-match flush: match:state (the winning call, its cells, the
  // fifth line, winnerId) and match:ended land together, so the phase change
  // and the win are diffed in ONE batch.
  const playing = inputs({
    phase: "playing",
    match: match({ calledNumbers: [7], board: BOARD, currentTurnPlayerId: "me" }),
  });
  // Something the board was still animating when the match ended.
  const started = inputs({ phase: "playing", match: match({ calledNumbers: [], board: BOARD }) });
  const midMatch = advanceJuice({ ...INITIAL_JUICE_QUEUE_STATE, previous: started }, playing);
  assert.deepEqual(
    midMatch.state.queue.map((entry) => entry.event.kind),
    ["number_called", "cells_marked"],
  );

  const finished = inputs({
    phase: "finished",
    match: match({ calledNumbers: [7, 13], board: BOARD, currentTurnPlayerId: "me", winnerId: "me" }),
  });
  const result = advanceJuice(midMatch.state, finished);

  // The sounds are untouched - the last call still ticks, its cell still
  // thocks, and the win note plays.
  assert.deepEqual(
    result.fresh.map((event) => event.kind),
    ["phase_changed", "number_called", "cells_marked", "match_won"],
  );
  // But the board is gone, so only the result card's own event is queued.
  assert.deepEqual(
    result.state.queue.map((entry) => entry.event.kind),
    ["match_won"],
  );
});

test("advanceJuice: entering the playing phase clears nothing (the board is about to mount)", () => {
  // Synthetic pair: a real draft snapshot carries no match, which diffJuice
  // treats as a first sighting - this one exists to exercise the boundary
  // rule itself, which must fire on the DIRECTION of the phase change and not
  // merely on there being one.
  const draft = inputs({ phase: "draft", match: match({ calledNumbers: [], board: BOARD }) });
  const playing = inputs({ phase: "playing", match: match({ calledNumbers: [7], board: BOARD }) });
  const stale = withEventIds([called(3)], 9).entries;
  const seeded = { previous: draft, nextId: 10, queue: stale };

  const result = advanceJuice(seeded, playing);

  assert.deepEqual(
    result.state.queue.map((entry) => entry.event.kind),
    ["number_called", "number_called", "cells_marked"],
  );
});

/*
 * C1 (Task 4 review round 1): an unconsumed `match_won` must not ride into
 * the next match and arm the result card a second time. Two remedies, both
 * covered below - `leavesFinishedPhase`/`dropFinishedEvents` (the mirror of
 * M4's `leavesPlayingPhase`/`dropInMatchEvents`), and the `.at(-1)` selection
 * MatchResult.tsx now uses so a leaked older id could never be armed on even
 * if the first remedy were somehow bypassed.
 */

test("leavesFinishedPhase: only a phase change AWAY from finished is a boundary", () => {
  assert.equal(leavesFinishedPhase([{ kind: "phase_changed", from: "finished", to: "lobby" }]), true);
  assert.equal(leavesFinishedPhase([{ kind: "phase_changed", from: "finished", to: "draft" }]), true);
  // A reset carries `phase: null` (hooks/useRoom.ts's "reset" action nulls
  // `lobby`/`matchEnded` together) - `from` cannot be trusted here, which is
  // exactly why this checks `to` alone, the same asymmetry leavesPlayingPhase
  // already relies on.
  assert.equal(leavesFinishedPhase([{ kind: "phase_changed", from: null, to: "draft" }]), true);
  assert.equal(leavesFinishedPhase([{ kind: "phase_changed", from: "playing", to: "finished" }]), false);
  assert.equal(leavesFinishedPhase([called(7), marked(6)]), false);
});

test("dropFinishedEvents drops match_won and returns the SAME array when there is nothing to drop", () => {
  const { entries } = withEventIds([called(7), won(true)], 1);
  assert.deepEqual(
    dropFinishedEvents(entries).map((entry) => entry.event.kind),
    ["number_called"],
  );

  const nothingToDrop = withEventIds([called(7)], 1).entries;
  assert.equal(dropFinishedEvents(nothingToDrop), nothingToDrop);
});

test("advanceJuice retires a stale match_won when the phase leaves finished BEFORE the card ever consumes it (C1)", () => {
  // Reproduces the reviewer's exact leak: MatchResult only calls consume()
  // at the END of the celebration timer (WIN_SEQUENCE_TOTAL_MS), but "Play
  // Again" is on the card from its first frame - leaveRoom -> reset can take
  // the phase out of `finished` well before that timer ever fires. This test
  // never calls consumeEvent for the first match_won at all, exactly
  // reproducing that: nobody ever retires it except the phase boundary.
  const playing1 = inputs({ phase: "playing", match: match({ calledNumbers: [7], winnerId: undefined }) });
  const finished1 = inputs({ phase: "finished", match: match({ calledNumbers: [7], winnerId: "me" }) });
  const afterFinish1 = advanceJuice({ ...INITIAL_JUICE_QUEUE_STATE, previous: playing1 }, finished1);
  assert.deepEqual(
    afterFinish1.state.queue.map((entry) => entry.event.kind),
    ["match_won"],
  );
  const staleId = afterFinish1.state.queue[0]!.id;

  // Play Again: leaveRoom -> dispatch({type:"reset"}) drops phase to null
  // with no match (useRoom.ts). diffJuice has nothing to compare and nothing
  // to a produce for this step - the queue is untouched, still holding the
  // stale id, exactly like the reviewer's proof ("after leaveRoom:
  // ['4:match_won']").
  const resetSnapshot = inputs({ phase: null, match: null });
  const afterReset = advanceJuice(afterFinish1.state, resetSnapshot);
  assert.deepEqual(afterReset.fresh, []);
  assert.equal(afterReset.state.queue, afterFinish1.state.queue);

  // The next real snapshot: a new match's draft view lands, WITHOUT the
  // card's timer ever having consumed the first match's match_won. This is
  // the phase_changed that must retire it - the C1 fix.
  const draft2 = inputs({ phase: "draft", match: null });
  const afterDraft2 = advanceJuice(afterReset.state, draft2);
  assert.deepEqual(
    afterDraft2.fresh.map((event) => event.kind),
    ["phase_changed"],
  );
  assert.deepEqual(afterDraft2.state.queue, []); // the stale match_won is gone - it cannot ride into the next match

  // The second match plays out and finishes with a DIFFERENT winner.
  const playing2 = inputs({ phase: "playing", match: match({ calledNumbers: [3], winnerId: undefined }) });
  const afterPlaying2 = advanceJuice(afterDraft2.state, playing2);
  const finished2 = inputs({ phase: "finished", match: match({ calledNumbers: [3], winnerId: "foe" }) });
  const result = advanceJuice(afterPlaying2.state, finished2);

  // "next finish must arm exactly once, no replay": exactly ONE match_won in
  // the queue, and it is the SECOND match's - never the stale first one.
  const wonEntries = eventsOfKind(result.state.queue, "match_won");
  assert.equal(wonEntries.length, 1);
  assert.notEqual(wonEntries[0]!.id, staleId);
  assert.equal(wonEntries[0]!.event.winnerId, "foe");

  // "no double sound": the second finish's fresh batch carries exactly one
  // match_won - soundsFor fans out from `fresh`, so exactly one win/lose note
  // plays, never two.
  assert.deepEqual(
    result.fresh.filter((event) => event.kind === "match_won"),
    [{ kind: "match_won", winnerId: "foe", isMe: false }],
  );

  // What MatchResult actually arms on (its `.at(-1)` selector): the newest
  // id, confirming there is nothing left for a stale replay to attach to.
  assert.equal(eventsOfKind(result.state.queue, "match_won").at(-1)?.id, wonEntries[0]!.id);
});

test("eventsOfKind's last entry is the current match_won - MatchResult's `.at(-1)` never arms on a stale one (C1 remedy 2)", () => {
  // Defense-in-depth: even if two match_won entries were ever in the queue at
  // once (the phase-boundary retirement above should make this unreachable),
  // the card's selector must still pick the NEWEST, never replay the older.
  const stale = withEventIds([won(true)], 1);
  const fresh = withEventIds([won(false)], stale.nextId);
  const queue = [...stale.entries, ...fresh.entries];

  const selected = eventsOfKind(queue, "match_won").at(-1);

  assert.equal(selected?.id, fresh.entries[0]!.id);
  assert.equal(selected?.event.isMe, false);
});
