import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_STOP_WORDS, parseAllowlist, scanText } from "./language.mjs";

test("flags whole-word, case-insensitive Indonesian function words with line numbers", () => {
  const hits = scanText("// Papan pemain disusun saat draft\nconst x = 1;\n/* Yang penting */");
  assert.deepEqual(
    hits.map((h) => [h.line, h.word]),
    [
      [1, "papan"],
      [1, "pemain"],
      [1, "saat"],
      [3, "yang"],
    ],
  );
});

test("does not flag English words that merely contain a stop word", () => {
  assert.deepEqual(scanText("// initial payload: dataset, itemize, bisection"), []);
  assert.deepEqual(scanText("const skill = registry.getSkill(id); // Skill NFT catalog"), []);
});

test("allowlist rules: whole file, file:word, file:/regex/", () => {
  const allow = parseAllowlist(["docs/glossary.md", "src/a.ts:agar", "src/b.ts:/stop-list: .*yang/"].join("\n"));
  assert.deepEqual(scanText("yang untuk", { allow, file: "docs/glossary.md" }), []);
  assert.deepEqual(
    scanText("agar plate; yang", { allow, file: "src/a.ts" }).map((h) => h.word),
    ["yang"],
  );
  assert.deepEqual(scanText("stop-list: yang, untuk", { allow, file: "src/b.ts" }), []);
  assert.equal(scanText("stop-list: yang, untuk", { allow, file: "src/c.ts" }).length, 2);
});

test("allowlist parser ignores blank lines and # comments", () => {
  assert.deepEqual(parseAllowlist("# comment\n\nsrc/a.ts:agar\n"), [{ path: "src/a.ts", word: "agar" }]);
});

test("allowlist parser rejects a rule with an empty word/pattern", () => {
  assert.throws(() => parseAllowlist("src/a.ts:\n"), /empty word\/pattern/);
  assert.deepEqual(parseAllowlist("src/a.ts\n"), [{ path: "src/a.ts" }]);
});

test("the default stop-list contains the spec's words and not the product noun skill", () => {
  for (const w of ["yang", "untuk", "dengan", "tidak", "pemain", "papan", "giliran"])
    assert.ok(DEFAULT_STOP_WORDS.includes(w), w);
  assert.ok(!DEFAULT_STOP_WORDS.includes("skill"));
});
