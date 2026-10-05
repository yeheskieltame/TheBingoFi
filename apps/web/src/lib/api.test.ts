import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import { getDailyStreak, getDailyToday, postDailyPlay } from "./api.ts";

/** Captures the fetch calls an api.ts helper makes, answering with an empty success envelope. */
function captureFetch(t: TestContext) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ok: true, data: null }));
  });
  return calls;
}

describe("daily API auth contract", () => {
  it("postDailyPlay sends the identity token as a bearer header, and only nickname + board", async (t) => {
    const calls = captureFetch(t);
    await postDailyPlay({ nickname: "Alice", board: [1, 2, 3] }, "tok123");

    const headers = calls[0]!.init!.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer tok123");
    assert.equal(headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(calls[0]!.init!.body as string), { nickname: "Alice", board: [1, 2, 3] });
  });

  it("postDailyPlay without a token sends no Authorization header (the server answers 401)", async (t) => {
    const calls = captureFetch(t);
    await postDailyPlay({ nickname: "Alice", board: [] }, undefined);

    const headers = calls[0]!.init!.headers as Record<string, string>;
    assert.equal("Authorization" in headers, false);
  });

  it("daily reads never send a client date", async (t) => {
    const calls = captureFetch(t);
    await getDailyToday();
    await getDailyStreak("550e8400-e29b-41d4-a716-446655440000");

    for (const { url } of calls) assert.doesNotMatch(url, /date=/);
  });
});
