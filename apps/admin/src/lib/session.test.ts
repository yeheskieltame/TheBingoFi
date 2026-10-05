import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyMe,
  loadSession,
  parseSession,
  SESSION_KEY,
  sameWallet,
  saveSession,
  type StorageLike,
} from "./session.ts";
import { createSessionStore } from "./sessionStore.ts";

const now = Date.parse("2026-10-06T12:00:00Z");
const session = {
  token: "tok",
  wallet: "0xAbC",
  role: "admin" as const,
  expiresAt: "2026-10-07T12:00:00Z",
};

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe("parseSession", () => {
  it("accepts a well-formed, unexpired session", () => {
    assert.deepEqual(parseSession(JSON.stringify(session), now), session);
  });

  it("rejects missing, malformed, unknown role and expired", () => {
    assert.equal(parseSession(null, now), null);
    assert.equal(parseSession("{", now), null);
    assert.equal(parseSession("null", now), null);
    assert.equal(parseSession(JSON.stringify({ ...session, token: "" }), now), null);
    assert.equal(parseSession(JSON.stringify({ ...session, role: "root" }), now), null);
    assert.equal(parseSession(JSON.stringify({ ...session, expiresAt: "soon" }), now), null);
    assert.equal(parseSession(JSON.stringify({ ...session, expiresAt: "2026-10-06T11:59:59Z" }), now), null);
  });

  it("drops unknown fields", () => {
    assert.deepEqual(parseSession(JSON.stringify({ ...session, extra: 1 }), now), session);
  });
});

describe("load/save", () => {
  it("round-trips and clears", () => {
    const storage = memoryStorage();
    saveSession(storage, session);
    assert.deepEqual(loadSession(storage, now), session);
    saveSession(storage, null);
    assert.equal(storage.data.has(SESSION_KEY), false);
  });

  it("removes a stale entry on load", () => {
    const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify({ ...session, expiresAt: "2020-01-01T00:00:00Z" }) });
    assert.equal(loadSession(storage, now), null);
    assert.equal(storage.data.has(SESSION_KEY), false);
  });

  it("survives blocked storage", () => {
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    assert.equal(loadSession(blocked, now), null);
    assert.doesNotThrow(() => saveSession(blocked, session));
    assert.equal(loadSession(undefined, now), null);
  });
});

describe("applyMe and sameWallet", () => {
  it("keeps the reference when nothing changed", () => {
    assert.equal(applyMe(session, { wallet: "0xAbC", role: "admin" }), session);
  });

  it("picks up a role change", () => {
    assert.deepEqual(applyMe(session, { wallet: "0xAbC", role: "viewer" }), { ...session, role: "viewer" });
  });

  it("compares wallets case-insensitively", () => {
    assert.equal(sameWallet("0xABC", "0xabc"), true);
    assert.equal(sameWallet("0xabc", "0xabd"), false);
  });
});

describe("createSessionStore", () => {
  it("reads storage lazily, notifies on change and persists", () => {
    const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify({ ...session, expiresAt: "2099-01-01T00:00:00Z" }) });
    const store = createSessionStore(() => storage);
    assert.equal(store.get()?.token, "tok");
    assert.equal(store.get(), store.get());

    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.set(null);
    assert.equal(store.get(), null);
    assert.equal(storage.data.has(SESSION_KEY), false);
    assert.equal(calls, 1);

    store.set(null);
    assert.equal(calls, 1, "no-op set does not notify");

    unsubscribe();
    store.set(session);
    assert.equal(calls, 1);
    assert.equal(store.get(), session);
    assert.ok(storage.data.has(SESSION_KEY));
  });
});
