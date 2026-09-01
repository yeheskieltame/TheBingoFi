#!/usr/bin/env node
/** Fails when any tracked text file contains Indonesian (spec §14). Usage: node scripts/check-language.mjs [path…] [--list-words] */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_STOP_WORDS, EXCLUDED_PREFIXES, TEXT_EXTENSIONS, parseAllowlist, scanText } from "./lib/language.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
if (args.includes("--list-words")) {
  console.log(DEFAULT_STOP_WORDS.join("\n"));
  process.exit(0);
}
const scopes = args.filter((a) => !a.startsWith("--"));
const allowPath = path.join(root, "scripts", "check-language.allow");
const allow = existsSync(allowPath) ? parseAllowlist(readFileSync(allowPath, "utf8")) : [];

const tracked = execFileSync("git", ["ls-files", "-z", "--", ...(scopes.length ? scopes : ["."])], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")
  .filter(Boolean)
  .filter((f) => TEXT_EXTENSIONS.includes(path.extname(f)) || f.endsWith(".env.example"))
  .filter((f) => !EXCLUDED_PREFIXES.some((p) => f === p || f.startsWith(p)));

let total = 0;
for (const file of tracked) {
  const text = readFileSync(path.join(root, file), "utf8");
  for (const hit of scanText(text, { allow, file })) {
    total += 1;
    console.log(`${file}:${hit.line}: ${hit.word} — ${hit.text.trim().slice(0, 120)}`);
  }
}
if (total > 0) {
  console.error(
    `\ncheck-language: ${total} hit(s). Translate the text or add a justified entry to scripts/check-language.allow.`,
  );
  process.exit(1);
}
