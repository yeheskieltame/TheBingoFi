import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlazaMessage } from "@thebingofi/protocol";

import { groupPlazaThreads } from "./plazaThreads.ts";

function makeMessage(id: string, at: number, replyTo?: string): PlazaMessage {
  return { id, nickname: `nick-${id}`, text: `text-${id}`, at, ...(replyTo !== undefined ? { replyTo } : {}) };
}

test("groupPlazaThreads orders top-level posts newest-first", () => {
  const m1 = makeMessage("m1", 1);
  const m2 = makeMessage("m2", 2);
  const m3 = makeMessage("m3", 3);
  const threads = groupPlazaThreads([m1, m2, m3]);
  assert.deepEqual(
    threads.map((t) => t.post.id),
    ["m3", "m2", "m1"],
  );
});

test("groupPlazaThreads keeps a thread's replies oldest-first", () => {
  const post = makeMessage("post", 1);
  const reply1 = makeMessage("reply1", 2, "post");
  const reply2 = makeMessage("reply2", 3, "post");
  const threads = groupPlazaThreads([post, reply1, reply2]);
  assert.equal(threads.length, 1);
  assert.equal(threads[0]?.post.id, "post");
  assert.deepEqual(
    threads[0]?.replies.map((m) => m.id),
    ["reply1", "reply2"],
  );
});

test("groupPlazaThreads treats an unresolvable replyTo as a standalone post", () => {
  const post = makeMessage("post", 1);
  const orphan = makeMessage("orphan", 2, "does-not-exist");
  const threads = groupPlazaThreads([post, orphan]);
  // orphan arrives after post chronologically, so newest-post-first puts it first.
  assert.deepEqual(
    threads.map((t) => t.post.id),
    ["orphan", "post"],
  );
  assert.deepEqual(threads[0]?.replies, []);
  assert.deepEqual(threads[1]?.replies, []);
});

test("groupPlazaThreads combines ordering rules: newest post first, its own replies oldest first", () => {
  const m1 = makeMessage("m1", 1);
  const m2 = makeMessage("m2", 2);
  const reply1ToM1 = makeMessage("reply1ToM1", 3, "m1");
  const orphan = makeMessage("orphan", 4, "unknown");
  const reply2ToM1 = makeMessage("reply2ToM1", 5, "m1");

  const threads = groupPlazaThreads([m1, m2, reply1ToM1, orphan, reply2ToM1]);

  assert.deepEqual(
    threads.map((t) => t.post.id),
    ["orphan", "m2", "m1"],
  );
  assert.deepEqual(
    threads.find((t) => t.post.id === "m1")?.replies.map((m) => m.id),
    ["reply1ToM1", "reply2ToM1"],
  );
  assert.deepEqual(threads.find((t) => t.post.id === "m2")?.replies, []);
  assert.deepEqual(threads.find((t) => t.post.id === "orphan")?.replies, []);
});

test("groupPlazaThreads returns an empty array for an empty history", () => {
  assert.deepEqual(groupPlazaThreads([]), []);
});
