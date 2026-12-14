/**
 * Unit tests for Plaza's pure logic (validation, rate limiting, ring
 * buffer) - no socket involved. Socket-level wiring (broadcast to every
 * socket with the Clubhouse open, ack shape) is covered separately in
 * realtime/realtime.test.ts. addMessage/getHistory are async (see
 * plaza.ts's doc - they may go through Postgres), so every call here is
 * awaited even though the default (no DATABASE_URL) store resolves them
 * synchronously-in-spirit.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { BOARD_SIZE } from "@thebingofi/engine";
import { createPlazaStore, PLAZA_HISTORY_LIMIT, PLAZA_RATE_LIMIT_MS } from "./plaza.ts";

/**
 * assert.rejects predicate: the rejection must carry this exact stable
 * `code` (see @thebingofi/protocol's ErrorCode). Used instead of matching
 * the English message, which is explicitly NOT a stable contract.
 */
function rejectsWithCode(code: string) {
  return (err: unknown): true => {
    assert.equal((err as { code?: string }).code, code);
    return true;
  };
}

/** 1, 2, ..., 25 - a structurally valid board (same shape draft:submit requires - see engine/board.ts's validateBoard). */
const VALID_BOARD = Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);

// -- addMessage: happy path -------------------------------------------------

test("addMessage tags each account with its own author key, kept across nickname changes, so muting one guest never mutes another of the same name", async () => {
  const plaza = createPlazaStore();
  const a1 = await plaza.addMessage("s1", { nickname: "Alex", text: "hi" }, 1000, "account-a");
  const b = await plaza.addMessage("s2", { nickname: "Alex", text: "hi" }, 1000, "account-b");
  const a2 = await plaza.addMessage("s3", { nickname: "Renamed", text: "hi" }, 10_000, "account-a");
  assert.ok(a1.author);
  assert.notEqual(a1.author, b.author);
  assert.equal(a1.author, a2.author);
  assert.ok(!a1.author.includes("account-a"));
});

test("addMessage returns a message with id/nickname/text/at, no skillId/replyTo when omitted", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage("s1", { nickname: "Alice", text: "gm" }, 1000);
  assert.equal(msg.nickname, "Alice");
  assert.equal(msg.text, "gm");
  assert.equal(msg.at, 1000);
  assert.equal(msg.skillId, undefined);
  assert.equal(msg.replyTo, undefined);
  assert.equal(typeof msg.id, "string");
  assert.ok(msg.id.length > 0);
});

test("addMessage trims nickname and text", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage("s1", { nickname: "  Alice  ", text: "  gm  " }, 1000);
  assert.equal(msg.nickname, "Alice");
  assert.equal(msg.text, "gm");
});

test("addMessage accepts an optional positive-integer skillId", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage("s1", { nickname: "Alice", text: "check my skill", skillId: 3 }, 1000);
  assert.equal(msg.skillId, 3);
});

test("two different sockets each get their own message id", async () => {
  const plaza = createPlazaStore();
  const a = await plaza.addMessage("s1", { nickname: "Alice", text: "one" }, 1000);
  const b = await plaza.addMessage("s2", { nickname: "Bob", text: "two" }, 1000);
  assert.notEqual(a.id, b.id);
});

// -- validation --------------------------------------------------------

test("addMessage rejects a non-integer, zero, or negative skillId", async () => {
  const plaza = createPlazaStore();
  for (const bad of [0, -1, 1.5, "3"]) {
    await assert.rejects(() => plaza.addMessage("s1", { nickname: "Alice", text: "x", skillId: bad }, 1000));
  }
});

test("addMessage rejects an empty or whitespace-only text", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "" }, 1000),
    rejectsWithCode("MESSAGE_EMPTY"),
  );
  await assert.rejects(
    () => plaza.addMessage("s2", { nickname: "Alice", text: "   " }, 1000),
    rejectsWithCode("MESSAGE_EMPTY"),
  );
});

test("addMessage rejects text longer than 280 characters", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "x".repeat(281) }, 1000),
    rejectsWithCode("MESSAGE_TOO_LONG"),
  );
});

test("addMessage accepts text at exactly 280 characters", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage("s1", { nickname: "Alice", text: "x".repeat(280) }, 1000);
  assert.equal(msg.text.length, 280);
});

test("addMessage rejects an empty or too-long nickname", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() => plaza.addMessage("s1", { nickname: "", text: "x" }, 1000));
  await assert.rejects(() => plaza.addMessage("s2", { nickname: "x".repeat(25), text: "x" }, 1000));
});

test("addMessage rejects a missing/non-object input", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() => plaza.addMessage("s1", undefined, 1000));
  await assert.rejects(() => plaza.addMessage("s2", "not an object", 1000));
});

// -- replies (comments) --------------------------------------------------
//
// Single-level "comment" support: a message may optionally carry `replyTo`,
// the id of an existing top-level message. Max depth is 1 - a message that
// is itself a reply can't be replied to. See plaza.ts's top doc.

test("addMessage accepts a replyTo pointing at an existing top-level message", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("s1", { nickname: "Alice", text: "top-level" }, 1000);
  const reply = await plaza.addMessage("s2", { nickname: "Bob", text: "a reply", replyTo: parent.id }, 1000);
  assert.equal(reply.replyTo, parent.id);
  assert.equal(reply.text, "a reply");
});

test("addMessage rejects a non-string or empty/whitespace-only replyTo", async () => {
  const plaza = createPlazaStore();
  for (const bad of [123, "", "   "]) {
    await assert.rejects(() => plaza.addMessage("s1", { nickname: "Alice", text: "x", replyTo: bad }, 1000));
  }
});

test("addMessage's attachment rejections all carry INVALID_ATTACHMENT", async () => {
  const plaza = createPlazaStore();
  const bad: unknown[] = [
    "not-an-object",
    { kind: "unknown" },
    { kind: "skill", skillId: 0 },
    { kind: "result", won: "yes", lines: 1, calls: 1 },
    { kind: "board", numbers: [1, 2, 3] },
  ];
  for (const attachment of bad) {
    await assert.rejects(
      () => plaza.addMessage(`s-${String(bad.indexOf(attachment))}`, { nickname: "A", text: "x", attachment }, 1000),
      rejectsWithCode("INVALID_ATTACHMENT"),
    );
  }
});

test("addMessage rejects a replyTo pointing at a message id that does not exist", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "orphan reply", replyTo: "no-such-id" }, 1000),
    /Parent message not found/,
  );
});

test("addMessage rejects replying to a message that is itself a reply (max depth 1)", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("s1", { nickname: "Alice", text: "top-level" }, 1000);
  const reply = await plaza.addMessage("s2", { nickname: "Bob", text: "first-level reply", replyTo: parent.id }, 1000);
  await assert.rejects(
    () => plaza.addMessage("s3", { nickname: "Carol", text: "nested reply", replyTo: reply.id }, 1000),
    /max thread depth is 1/i,
  );
});

test("BIN-95: a rejected reply (bad replyTo) still takes the rate-limit slot", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage("s1", { nickname: "Alice", text: "bad reply", replyTo: "no-such-id" }, 1000),
  );
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "now valid" }, 1000),
    rejectsWithCode("RATE_LIMITED"),
  );
  const ok = await plaza.addMessage("s1", { nickname: "Alice", text: "now valid" }, 1000 + PLAZA_RATE_LIMIT_MS);
  assert.equal(ok.text, "now valid");
});

test("getHistory includes posts and replies together, chronological and flat (not grouped into threads)", async () => {
  const plaza = createPlazaStore();
  const post1 = await plaza.addMessage("s1", { nickname: "Alice", text: "post 1" }, 1000);
  const reply1 = await plaza.addMessage("s2", { nickname: "Bob", text: "reply to post 1", replyTo: post1.id }, 1001);
  const post2 = await plaza.addMessage("s3", { nickname: "Carol", text: "post 2" }, 1002);

  const history = await plaza.getHistory();
  assert.deepEqual(
    history.map((m) => m.id),
    [post1.id, reply1.id, post2.id],
  );
  assert.equal(history[0]!.replyTo, undefined);
  assert.equal(history[1]!.replyTo, post1.id);
  assert.equal(history[2]!.replyTo, undefined);
});

test("a reply survives in getHistory after its parent ages out of the in-memory ring buffer, without crashing", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("parent-socket", { nickname: "Alice", text: "parent" }, 0);
  const reply = await plaza.addMessage("reply-socket", { nickname: "Bob", text: "a reply", replyTo: parent.id }, 1);

  // One fewer filler than PLAZA_HISTORY_LIMIT so the buffer (parent + reply
  // + fillers) crosses the cap by exactly 1 - evicting only the oldest
  // entry (the parent), leaving the reply in place.
  for (let i = 0; i < PLAZA_HISTORY_LIMIT - 1; i++) {
    await plaza.addMessage(`filler-socket-${i}`, { nickname: "Filler", text: `filler ${i}` }, 1000 + i);
  }

  const history = await plaza.getHistory();
  const ids = history.map((m) => m.id);
  assert.ok(!ids.includes(parent.id), "parent should have aged out of the ring buffer");
  assert.ok(ids.includes(reply.id), "reply should still be present, unaffected by its parent's eviction");
  assert.equal(history.find((m) => m.id === reply.id)!.replyTo, parent.id, "reply keeps its (now-dangling) replyTo id");
});

test("addMessage rejects a NEW reply whose parent has already aged out of the ring buffer", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("parent-socket", { nickname: "Alice", text: "parent" }, 0);

  for (let i = 0; i < PLAZA_HISTORY_LIMIT; i++) {
    await plaza.addMessage(`filler-socket-${i}`, { nickname: "Filler", text: `filler ${i}` }, 1000 + i);
  }

  await assert.rejects(
    () => plaza.addMessage("late-socket", { nickname: "Bob", text: "too late", replyTo: parent.id }, 999_999),
    /Parent message not found/,
  );
});

// -- attachments -----------------------------------------------------------
//
// Structured `attachment` (see plaza.ts's PlazaAttachment) - the richer
// successor to bare `skillId`. Three kinds: "skill", "result", "board".
// Every kind is validated strictly (untrusted chat input, see plaza.ts's
// top doc) - a rejected attachment rejects the whole message, never stored
// half-valid.

test("addMessage accepts a 'skill' attachment and returns/stores it as-is", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage(
    "s1",
    { nickname: "Alice", text: "check my skill", attachment: { kind: "skill", skillId: 3 } },
    1000,
  );
  assert.deepEqual(msg.attachment, { kind: "skill", skillId: 3 });

  const history = await plaza.getHistory();
  assert.deepEqual(history[0]!.attachment, { kind: "skill", skillId: 3 });
});

test("addMessage accepts a 'result' attachment with all fields, opponent trimmed", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage(
    "s1",
    {
      nickname: "Alice",
      text: "gg",
      attachment: { kind: "result", won: true, lines: 5, calls: 18, opponent: "  Bob  " },
    },
    1000,
  );
  assert.deepEqual(msg.attachment, { kind: "result", won: true, lines: 5, calls: 18, opponent: "Bob" });
});

test("addMessage rejects a 'result' card no board can produce: more lines than its calls can complete", async () => {
  const plaza = createPlazaStore();
  let socket = 0;
  const send = (lines: number, calls: number, won = true) =>
    plaza.addMessage(
      `s${++socket}`,
      { nickname: "Alice", text: "x", attachment: { kind: "result", won, lines, calls } },
      1000,
    );
  // Fewest cells for k lines: 5 for one line, 16 for a BINGO, all 25 for 12. A Wild Daub or Nullify card
  // marks one more cell without a call, two at most.
  for (const [lines, calls] of [
    [1, 2],
    [5, 13],
    [12, 22],
    [12, 1],
  ] as const) {
    await assert.rejects(
      () => send(lines, calls),
      rejectsWithCode("INVALID_ATTACHMENT"),
      `${lines} lines/${calls} calls`,
    );
  }
  for (const [lines, calls, won] of [
    [1, 3, false],
    [5, 14, true],
    [12, 23, true],
    [3, 25, true], // everyone else left: a win under 5 lines
    [6, 21, false], // a BINGO that lost on turn order
    [0, 1, false],
  ] as const) {
    assert.equal((await send(lines, calls, won)).attachment?.kind, "result", `${lines} lines/${calls} calls`);
  }
});

test("addMessage accepts a 'result' attachment without the optional opponent", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage(
    "s1",
    { nickname: "Alice", text: "lost this one", attachment: { kind: "result", won: false, lines: 2, calls: 25 } },
    1000,
  );
  assert.deepEqual(msg.attachment, { kind: "result", won: false, lines: 2, calls: 25 });
});

test("addMessage accepts a 'board' attachment, numbers only", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage(
    "s1",
    { nickname: "Alice", text: "my board", attachment: { kind: "board", numbers: VALID_BOARD } },
    1000,
  );
  assert.deepEqual(msg.attachment, { kind: "board", numbers: VALID_BOARD });
});

test("addMessage accepts a 'board' attachment with marked cells", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage(
    "s1",
    {
      nickname: "Alice",
      text: "almost bingo",
      attachment: { kind: "board", numbers: VALID_BOARD, marked: [1, 2, 3, 4, 5] },
    },
    1000,
  );
  assert.deepEqual(msg.attachment, { kind: "board", numbers: VALID_BOARD, marked: [1, 2, 3, 4, 5] });
});

test("addMessage rejects a missing/non-object attachment shape", async () => {
  const plaza = createPlazaStore();
  for (const bad of ["skill", 123, ["kind"]]) {
    await assert.rejects(() => plaza.addMessage("s1", { nickname: "Alice", text: "x", attachment: bad }, 1000));
  }
});

test("addMessage rejects an attachment.kind outside skill/result/board", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "x", attachment: { kind: "nonsense" } }, 1000),
    /attachment\.kind must be/,
  );
});

test("addMessage rejects a 'skill' attachment with a non-positive-integer skillId", async () => {
  const plaza = createPlazaStore();
  for (const bad of [0, -1, 1.5, "3"]) {
    await assert.rejects(() =>
      plaza.addMessage("s1", { nickname: "Alice", text: "x", attachment: { kind: "skill", skillId: bad } }, 1000),
    );
  }
});

test("addMessage rejects a 'result' attachment with a non-boolean won", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage(
      "s1",
      { nickname: "Alice", text: "x", attachment: { kind: "result", won: "yes", lines: 1, calls: 5 } },
      1000,
    ),
  );
});

test("addMessage rejects a 'result' attachment with lines out of 0-12 range", async () => {
  const plaza = createPlazaStore();
  for (const lines of [-1, 13, 1.5]) {
    await assert.rejects(() =>
      plaza.addMessage(
        "s1",
        { nickname: "Alice", text: "x", attachment: { kind: "result", won: true, lines, calls: 5 } },
        1000,
      ),
    );
  }
});

test("addMessage rejects a 'result' attachment with calls out of 1-25 range", async () => {
  const plaza = createPlazaStore();
  for (const calls of [0, 26, 3.5]) {
    await assert.rejects(() =>
      plaza.addMessage(
        "s1",
        { nickname: "Alice", text: "x", attachment: { kind: "result", won: true, lines: 1, calls } },
        1000,
      ),
    );
  }
});

test("addMessage rejects a 'result' attachment with an opponent longer than 24 characters", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage(
      "s1",
      {
        nickname: "Alice",
        text: "x",
        attachment: { kind: "result", won: true, lines: 1, calls: 5, opponent: "x".repeat(25) },
      },
      1000,
    ),
  );
});

test("addMessage rejects a 'board' attachment whose numbers is not a valid board", async () => {
  const plaza = createPlazaStore();
  // duplicate (24 appears twice, 25 missing) - not a valid board, still 25 entries
  const invalidBoard = [...VALID_BOARD.slice(0, 24), 24];
  await assert.rejects(
    () =>
      plaza.addMessage(
        "s1",
        { nickname: "Alice", text: "x", attachment: { kind: "board", numbers: invalidBoard } },
        1000,
      ),
    /attachment\.numbers/,
  );
});

test("addMessage rejects a 'board' attachment whose numbers is not an array", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage(
      "s1",
      { nickname: "Alice", text: "x", attachment: { kind: "board", numbers: "not-an-array" } },
      1000,
    ),
  );
});

test("addMessage rejects a 'board' attachment with a non-array marked", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage(
      "s1",
      { nickname: "Alice", text: "x", attachment: { kind: "board", numbers: VALID_BOARD, marked: "nope" } },
      1000,
    ),
  );
});

test("addMessage rejects a 'board' attachment whose marked contains a duplicate", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage(
      "s1",
      { nickname: "Alice", text: "x", attachment: { kind: "board", numbers: VALID_BOARD, marked: [1, 1] } },
      1000,
    ),
  );
});

test("addMessage rejects a 'board' attachment whose marked contains a value outside 1-25", async () => {
  const plaza = createPlazaStore();
  for (const bad of [0, 26, 1.5]) {
    await assert.rejects(() =>
      plaza.addMessage(
        "s1",
        { nickname: "Alice", text: "x", attachment: { kind: "board", numbers: VALID_BOARD, marked: [bad] } },
        1000,
      ),
    );
  }
});

test("addMessage rejects a 'board' attachment whose marked has more than 25 entries", async () => {
  const plaza = createPlazaStore();
  const oversized = Array.from({ length: BOARD_SIZE + 1 }, (_, i) => (i % 25) + 1); // 26 entries - rejected on length alone, before even checking duplicates
  await assert.rejects(
    () =>
      plaza.addMessage(
        "s1",
        { nickname: "Alice", text: "x", attachment: { kind: "board", numbers: VALID_BOARD, marked: oversized } },
        1000,
      ),
    /at most 25 entries/,
  );
});

test("BIN-95: a rejected attachment still takes the rate-limit slot", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() =>
    plaza.addMessage("s1", { nickname: "Alice", text: "bad", attachment: { kind: "skill", skillId: -1 } }, 1000),
  );
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "now valid" }, 1000),
    rejectsWithCode("RATE_LIMITED"),
  );
  const ok = await plaza.addMessage("s1", { nickname: "Alice", text: "now valid" }, 1000 + PLAZA_RATE_LIMIT_MS);
  assert.equal(ok.text, "now valid");
});

// -- backward compatibility: legacy skillId -> normalized attachment -------

test("addMessage's return value normalizes a legacy skillId-only send into attachment: { kind: 'skill', skillId }", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage("s1", { nickname: "Alice", text: "check my skill", skillId: 7 }, 1000);
  assert.equal(msg.skillId, 7);
  assert.deepEqual(msg.attachment, { kind: "skill", skillId: 7 });
});

test("getHistory normalizes a legacy skillId-only message into attachment: { kind: 'skill', skillId }", async () => {
  const plaza = createPlazaStore();
  await plaza.addMessage("s1", { nickname: "Alice", text: "check my skill", skillId: 7 }, 1000);
  const history = await plaza.getHistory();
  assert.deepEqual(history[0]!.attachment, { kind: "skill", skillId: 7 });
});

test("a message with neither skillId nor attachment has attachment undefined, on both addMessage's return and getHistory", async () => {
  const plaza = createPlazaStore();
  const msg = await plaza.addMessage("s1", { nickname: "Alice", text: "gm" }, 1000);
  assert.equal(msg.attachment, undefined);
  const history = await plaza.getHistory();
  assert.equal(history[0]!.attachment, undefined);
});

// -- rate limiting -------------------------------------------------------

test("addMessage enforces a minimum interval between messages from the same socket", async () => {
  const plaza = createPlazaStore();
  await plaza.addMessage("s1", { nickname: "Alice", text: "one" }, 1000);
  await assert.rejects(() =>
    plaza.addMessage("s1", { nickname: "Alice", text: "two" }, 1000 + PLAZA_RATE_LIMIT_MS - 1),
  );
  const ok = await plaza.addMessage("s1", { nickname: "Alice", text: "two" }, 1000 + PLAZA_RATE_LIMIT_MS);
  assert.equal(ok.text, "two");
});

test("a rate-limited rejection carries the stable code RATE_LIMITED", async () => {
  const plaza = createPlazaStore();
  await plaza.addMessage("s1", { nickname: "Alice", text: "one" }, 1000);
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "two" }, 1000 + PLAZA_RATE_LIMIT_MS - 1),
    (err: unknown) => {
      assert.equal((err as { code?: string }).code, "RATE_LIMITED");
      return true;
    },
  );
});

test("rate limit is per socket, not global", async () => {
  const plaza = createPlazaStore();
  await plaza.addMessage("s1", { nickname: "Alice", text: "one" }, 1000);
  const fromOther = await plaza.addMessage("s2", { nickname: "Bob", text: "hi" }, 1000);
  assert.equal(fromOther.text, "hi");
});

test("BIN-95: a rejected (invalid) message still takes the rate-limit slot", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(() => plaza.addMessage("s1", { nickname: "Alice", text: "" }, 1000));
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "now valid" }, 1000),
    rejectsWithCode("RATE_LIMITED"),
  );
  const ok = await plaza.addMessage("s1", { nickname: "Alice", text: "now valid" }, 1000 + PLAZA_RATE_LIMIT_MS);
  assert.equal(ok.text, "now valid");
});

test("the same rate limit applies to replies as to top-level posts", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("s1", { nickname: "Alice", text: "top-level" }, 1000);
  const firstReply = await plaza.addMessage("s2", { nickname: "Bob", text: "reply one", replyTo: parent.id }, 1000);
  assert.equal(firstReply.replyTo, parent.id);

  await assert.rejects(() =>
    plaza.addMessage("s2", { nickname: "Bob", text: "reply two", replyTo: parent.id }, 1000 + PLAZA_RATE_LIMIT_MS - 1),
  );
  const secondReply = await plaza.addMessage(
    "s2",
    { nickname: "Bob", text: "reply two", replyTo: parent.id },
    1000 + PLAZA_RATE_LIMIT_MS,
  );
  assert.equal(secondReply.text, "reply two");
});

// -- history ring buffer -------------------------------------------------

test("getHistory returns messages oldest -> newest, capped at PLAZA_HISTORY_LIMIT", async () => {
  const plaza = createPlazaStore();
  const total = PLAZA_HISTORY_LIMIT + 10;
  for (let i = 0; i < total; i++) {
    await plaza.addMessage("s1", { nickname: "Alice", text: `msg ${i}` }, 1000 + i * PLAZA_RATE_LIMIT_MS);
  }
  const history = await plaza.getHistory();
  assert.equal(history.length, PLAZA_HISTORY_LIMIT);
  assert.equal(history[0]!.text, "msg 10"); // oldest 10 evicted
  assert.equal(history[history.length - 1]!.text, `msg ${total - 1}`);
});

test("getHistory returns a defensive copy (mutating it doesn't affect the store)", async () => {
  const plaza = createPlazaStore();
  await plaza.addMessage("s1", { nickname: "Alice", text: "one" }, 1000);
  const history = await plaza.getHistory();
  history.pop();
  assert.equal((await plaza.getHistory()).length, 1);
});

test("getHistory is empty for a fresh store", async () => {
  const plaza = createPlazaStore();
  assert.deepEqual(await plaza.getHistory(), []);
});

// -- safety: rate limit, tidy text, nicknames, hidden threads ----------------

test("concurrent replies from one socket: exactly one gets the rate-limit slot", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("author", { nickname: "Alice", text: "top" }, 1000);
  const burst = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      plaza.addMessage("flooder", { nickname: "Bob", text: `reply ${i}`, replyTo: parent.id }, 5000),
    ),
  );
  assert.equal(burst.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of burst)
    if (r.status === "rejected") assert.equal((r.reason as { code?: string }).code, "RATE_LIMITED");
});

test("the rate limit follows the account across sockets", async () => {
  const plaza = createPlazaStore();
  await plaza.addMessage("tab-1", { nickname: "Alice", text: "one" }, 1000, "account-a");
  await assert.rejects(
    () => plaza.addMessage("tab-2", { nickname: "Alice", text: "two" }, 1500, "account-a"),
    rejectsWithCode("RATE_LIMITED"),
  );
  await plaza.addMessage("tab-3", { nickname: "Bob", text: "other account" }, 1500, "account-b");
});

test("BIN-95: a send rejected after the slot was taken (skill not owned) keeps the slot", async () => {
  const plaza = createPlazaStore();
  const notOwned = async () => false;
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "x", skillId: 3 }, 1000, "a", undefined, notOwned),
    rejectsWithCode("INVALID_ATTACHMENT"),
  );
  const owned = async (id: number) => id === 3;
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "mine", skillId: 3 }, 1000, "a", "0xw", owned),
    rejectsWithCode("RATE_LIMITED"),
  );
  const msg = await plaza.addMessage(
    "s1",
    { nickname: "Alice", text: "mine", skillId: 3 },
    1000 + PLAZA_RATE_LIMIT_MS,
    "a",
    "0xw",
    owned,
  );
  assert.equal(msg.attachment?.kind, "skill");
});

test("a skillId past the int4 column is a clean INVALID_ATTACHMENT, not an insert failure", async () => {
  const plaza = createPlazaStore();
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Alice", text: "x", skillId: 2 ** 31 }, 1000),
    rejectsWithCode("INVALID_ATTACHMENT"),
  );
  await assert.rejects(
    () =>
      plaza.addMessage("s2", { nickname: "Alice", text: "x", attachment: { kind: "skill", skillId: 2 ** 31 } }, 1000),
    rejectsWithCode("INVALID_ATTACHMENT"),
  );
});

test("text is tidied: control and invisible characters go, newline walls and mark floods are capped", async () => {
  const plaza = createPlazaStore();
  const nul = await plaza.addMessage("s1", { nickname: "Alice", text: "hello\u{0}world \u{D800}\u{202E}!" }, 1000);
  assert.equal(nul.text, "helloworld !");
  const wall = await plaza.addMessage("s2", { nickname: "Alice", text: `top${"\n".repeat(270)}bottom` }, 1000);
  assert.equal(wall.text, "top\n\nbottom");
  const lines = await plaza.addMessage("s3", { nickname: "Alice", text: Array(30).fill("a").join("\n") }, 1000);
  assert.equal(lines.text.split("\n").length, 10);
  const zalgo = await plaza.addMessage("s4", { nickname: "Alice", text: `Z${"\u{301}".repeat(276)}` }, 1000);
  assert.equal(zalgo.text, `Z${"\u{301}".repeat(4)}`);
  const emoji = await plaza.addMessage("s5", { nickname: "Alice", text: "gg \u{1F469}\u{200D}\u{1F4BB}" }, 1000);
  assert.equal(emoji.text, "gg \u{1F469}\u{200D}\u{1F4BB}", "emoji sequences keep their joiner");
  for (const [i, blank] of [
    "\u{200B}\u{200B}",
    "\u{200D}",
    "\u{3164}\u{3164}",
    "\u{2800}\u{2800}",
    "\u{AD}",
  ].entries()) {
    await assert.rejects(
      () => plaza.addMessage(`blank-${i}`, { nickname: "Alice", text: blank }, 1000),
      rejectsWithCode("MESSAGE_EMPTY"),
      JSON.stringify(blank),
    );
  }
});

test("Plaza nicknames follow the shared rule: no NUL, invisible, reserved or blocked names", async () => {
  const plaza = createPlazaStore();
  const bad = ["Bad\u{0}Nick", "\u{200B}\u{200B}", "\u{3164}", "TheBingoFi Admin", "Bot Lv10", "fuck_you"];
  for (const [i, nickname] of bad.entries()) {
    await assert.rejects(
      () => plaza.addMessage(`s${i}`, { nickname, text: "hi" }, 1000),
      rejectsWithCode("INVALID_NICKNAME"),
      JSON.stringify(nickname),
    );
  }
});

test("a result card's opponent is tidied and word-filtered like post text", async () => {
  const plaza = createPlazaStore();
  const attachment = { kind: "result", won: true, lines: 5, calls: 14, opponent: "fucking\u{0} idiot" };
  const msg = await plaza.addMessage("s1", { nickname: "Alice", text: "gg", attachment }, 1000);
  assert.deepEqual(msg.attachment, { kind: "result", won: true, lines: 5, calls: 14, opponent: "****ing idiot" });
});

test("the returned reply carries the parent's canonical id, whatever case the client sent", async () => {
  const plaza = createPlazaStore();
  const parent = await plaza.addMessage("s1", { nickname: "Alice", text: "top" }, 1000);
  const reply = await plaza.addMessage("s2", { nickname: "Bob", text: "re", replyTo: parent.id.toUpperCase() }, 1000);
  assert.equal(reply.replyTo, parent.id);
});

test("BIN-68: reports from accounts that aren't established are kept but never hide a post", async () => {
  const plaza = createPlazaStore();
  const post = await plaza.addMessage("s1", { nickname: "Theo", text: "an honest post" }, 1000);
  for (const alt of ["alt1", "alt2", "alt3", "alt4", "alt5", "alt6"]) {
    assert.deepEqual(await plaza.report(post.id, alt, false), { hidden: false, messageId: post.id });
  }
  assert.equal((await plaza.report(post.id, "alt1", true))?.hidden, false, "a reporter counts once, as first filed");
  assert.equal((await plaza.report(post.id, "r1", true))?.hidden, false);
  assert.equal((await plaza.report(post.id, "r2", true))?.hidden, false);
  assert.equal((await plaza.report(post.id, "r3", true))?.hidden, true, "the threshold is unchanged");
});

test("a hidden post takes its replies out of history, and only the report that hid it says so", async () => {
  const plaza = createPlazaStore();
  const post = await plaza.addMessage("s1", { nickname: "Theo", text: "scam link" }, 1000);
  await plaza.addMessage("s2", { nickname: "Minjun", text: "this is a scam", replyTo: post.id }, 1001);
  const other = await plaza.addMessage("s3", { nickname: "Haeun", text: "gg all" }, 1002);
  const reports = await Promise.all(["r1", "r2", "r3", "r4", "r5"].map((who) => plaza.report(post.id, who)));
  assert.equal(reports.filter((r) => r?.hidden).length, 1, JSON.stringify(reports));
  assert.deepEqual(
    (await plaza.getHistory()).map((m) => m.id),
    [other.id],
  );
});

// -- BIN-95: bounded work per send ------------------------------------------

/** Runs `send` and asserts it settles (either way) in under 50 ms. */
async function settlesFast(label: string, send: () => Promise<unknown>): Promise<void> {
  const start = performance.now();
  await send().catch(() => undefined);
  const ms = performance.now() - start;
  assert.ok(ms < 50, `${label} took ${ms.toFixed(1)} ms`);
}

test("BIN-95: oversized or pathological text and attachment fields are refused or filtered in under 50 ms", async () => {
  const plaza = createPlazaStore();
  const longRuns = ["f".repeat(1e6), "k" + "1".repeat(1e6), " ".repeat(1e6), "k".repeat(1e6)];
  let at = 0;
  const send = (input: Record<string, unknown>) => plaza.addMessage(`s${at}`, input, (at += 1) * 10_000);
  for (const [i, run] of longRuns.entries()) {
    await settlesFast(`text ${i}`, () => send({ nickname: "Alice", text: run }));
    await settlesFast(`opponent ${i}`, () =>
      send({
        nickname: "Alice",
        text: "gg",
        attachment: { kind: "result", won: true, lines: 5, calls: 20, opponent: run },
      }),
    );
    await settlesFast(`nickname ${i}`, () => send({ nickname: run, text: "gg" }));
    await settlesFast(`replyTo ${i}`, () => send({ nickname: "Alice", text: "gg", replyTo: run }));
  }
  // Within the 280 limit, a fold that multiplies letters (one Roman numeral folds to three) stays fast.
  await settlesFast("folded text", () => send({ nickname: "Alice", text: "k".repeat(70) + "\u{2172}".repeat(210) }));
  await assert.rejects(() => send({ nickname: "Alice", text: "x".repeat(2000) }), rejectsWithCode("MESSAGE_TOO_LONG"));
  await assert.rejects(
    () =>
      send({
        nickname: "Alice",
        text: "gg",
        attachment: { kind: "result", won: true, lines: 5, calls: 20, opponent: "x".repeat(2000) },
      }),
    rejectsWithCode("INVALID_ATTACHMENT"),
  );
});

test("BIN-95: normal text comes out exactly as before", async () => {
  const plaza = createPlazaStore();
  const cases: readonly (readonly [string, string])[] = [
    ["gg, shit happens  \nnext round", "gg, **** happens\nnext round"],
    ["fuuuuuuuuck", "***********"],
    ["what a game\t \n\n\n\nrematch?", "what a game\n\nrematch?"],
    ["Niger and Nigeria are countries", "Niger and Nigeria are countries"],
    ["skill yourself up", "skill yourself up"],
  ];
  for (const [i, [text, stored]] of cases.entries()) {
    const message = await plaza.addMessage(`s${i}`, { nickname: "Alice", text }, 1000);
    assert.equal(message.text, stored, text);
  }
});

test("a result card no board can reach (12 lines after 1 call) is refused outright", async () => {
  const plaza = createPlazaStore();
  const impossible = { kind: "result", won: true, lines: 12, calls: 1, opponent: "Bot Lv10" };
  await assert.rejects(
    () => plaza.addMessage("s1", { nickname: "Host", text: "ez", attachment: impossible }, 1000),
    rejectsWithCode("INVALID_ATTACHMENT"),
  );
});
