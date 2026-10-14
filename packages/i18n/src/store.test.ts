import assert from "node:assert/strict";
import { test } from "node:test";

import type * as Store from "./store.ts";

test("a stored locale sets <html lang> on first read, not only on a manual switch", async () => {
  const html = { lang: "en" };
  const stored = new Map([["thebingofi:locale", "ko"]]);
  const scope = globalThis as Record<string, unknown>;
  scope.window = {
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: () => undefined },
  };
  scope.document = { documentElement: html };
  try {
    // A fresh module instance: the store initializes once per module.
    const store = (await import(new URL("./store.ts?stored-locale", import.meta.url).href)) as typeof Store;
    assert.equal(store.LOCALE_STORAGE_KEY, "thebingofi:locale");
    assert.equal(store.getLocale(), "ko");
    assert.equal(html.lang, "ko");
    store.setLocale("en");
    assert.equal(html.lang, "en");
  } finally {
    delete scope.window;
    delete scope.document;
  }
});
