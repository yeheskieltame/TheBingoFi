import assert from "node:assert/strict";
import { test } from "node:test";

import { type PendingCastEvent, type ResolvedCastEvent, skillCastFrom, skillCastKey } from "./skillCast.ts";

const pending = (over: Partial<PendingCastEvent> = {}): PendingCastEvent => ({
  id: 1,
  effectType: "WILD_DAUB",
  playerId: "me",
  byMe: true,
  ...over,
});

const resolved = (over: Partial<ResolvedCastEvent> = {}): ResolvedCastEvent => ({
  id: 2,
  effectType: "WILD_DAUB",
  playerId: "me",
  byMe: true,
  nullified: false,
  ...over,
});

test("skillCastFrom: nothing queued shows no card", () => {
  assert.equal(skillCastFrom([], [], false), null);
  assert.equal(skillCastFrom([], [], true), null);
});

test("skillCastFrom: an open window shows the card as pending", () => {
  const cast = skillCastFrom([pending()], [], true);

  assert.deepEqual(cast, {
    ids: [1],
    effectType: "WILD_DAUB",
    playerId: "me",
    byMe: true,
    outcome: "pending",
  });
});

test("skillCastFrom: a resolution decides the outcome and carries both ids away", () => {
  assert.deepEqual(skillCastFrom([pending()], [resolved()], false)?.outcome, "resolved");
  assert.deepEqual(skillCastFrom([pending()], [resolved({ nullified: true })], false), {
    ids: [1, 2],
    effectType: "WILD_DAUB",
    playerId: "me",
    byMe: true,
    outcome: "nullified",
  });
});

test("skillCastFrom: a resolution that arrives while the view still shows the window still wins", () => {
  // The nullify path broadcasts match:state first and skill:resolved second,
  // but React may flush them in either order - the resolution is the
  // authority either way.
  assert.equal(skillCastFrom([pending()], [resolved({ nullified: true })], true)?.outcome, "nullified");
});

test("skillCastFrom: a skill that never opened a window still gets its card", () => {
  // CELL_SWAP, or any skill used with no Nullify-capable opponent: the server
  // resolves it immediately, so there is a resolution and no pending event.
  const cast = skillCastFrom([], [resolved({ id: 7, effectType: "CELL_SWAP", playerId: "foe", byMe: false })], false);

  assert.deepEqual(cast, {
    ids: [7],
    effectType: "CELL_SWAP",
    playerId: "foe",
    byMe: false,
    outcome: "resolved",
  });
});

test("skillCastFrom: a window the view has closed with no resolution resolves the orphan card", () => {
  // The safety valve: without it the card would wait forever for a
  // skill:resolved this client never received.
  assert.equal(skillCastFrom([pending()], [], false)?.outcome, "resolved");
});

test("skillCastFrom: the pending event names the caster even when the resolution disagrees", () => {
  // Defensive: only one skill can be pending per room, so these always
  // describe the same cast - the pending event is the one that named the
  // caster while the window was open, so it wins.
  const cast = skillCastFrom(
    [pending({ effectType: "GHOST_CALL", playerId: "foe", byMe: false })],
    [resolved({ effectType: "WILD_DAUB", playerId: "me", byMe: true, nullified: true })],
    false,
  );

  assert.equal(cast?.effectType, "GHOST_CALL");
  assert.equal(cast?.playerId, "foe");
  assert.equal(cast?.byMe, false);
  assert.equal(cast?.outcome, "nullified");
});

test("skillCastFrom: the newest of each stream wins", () => {
  const cast = skillCastFrom(
    [pending({ id: 1 }), pending({ id: 4, effectType: "DOUBLE_CALL" })],
    [resolved({ id: 5, nullified: true }), resolved({ id: 9, nullified: false })],
    false,
  );

  assert.deepEqual(cast?.ids, [4, 9]);
  assert.equal(cast?.effectType, "DOUBLE_CALL");
  assert.equal(cast?.outcome, "resolved");
});

test("skillCastFrom: a resolution older than the pending event belongs to the previous cast", () => {
  // The retirement timer keeps a resolved/nullified cast's events in the
  // queue for ~640ms (SETTLE_MS 300 + EXIT_MS 340, SkillCastCard.tsx) after
  // its outcome lands. If a NEW skill_pending is queued inside that window,
  // its id is greater than the stale resolution's id - the guard must drop
  // the stale resolution rather than pair it with the new cast.
  const cast = skillCastFrom([pending({ id: 5 })], [resolved({ id: 2, nullified: true })], true);

  assert.deepEqual(cast, {
    ids: [5],
    effectType: "WILD_DAUB",
    playerId: "me",
    byMe: true,
    outcome: "pending",
  });
});

test("skillCastKey: stays stable when the resolution lands on an already-flying card", () => {
  // The whole point: the key must not change at the moment the card is
  // supposed to be animating OUT, or it remounts and re-flies instead.
  const flying = skillCastFrom([pending()], [], true)!;
  const settled = skillCastFrom([pending()], [resolved({ nullified: true })], false)!;

  assert.equal(skillCastKey(flying), skillCastKey(settled));
  assert.notEqual(skillCastKey(settled), skillCastKey(skillCastFrom([pending({ id: 11 })], [], true)!));
});
