/**
 * Copies the assets the film uses from their original sources into
 * `video/public/` (the folder Remotion serves via `staticFile()`).
 *
 * Copied, not committed twice: `video/public/` is in .gitignore.
 * The source stays single: NFT artwork and the background live in
 * `apps/web/public/`, screenshots live in `docs/images/`. If one of them
 * changes, run `npm run assets` (or just `npm run dev`, it runs
 * automatically via predev) and the film updates along with it without
 * needing to edit anything here.
 */

import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.join(HERE, "..");
const ROOT = path.join(VIDEO, "..");
const PUBLIC = path.join(VIDEO, "public");

/** [from (relative to repo root), to (relative to video/public)] */
const COPIES = [
  ["apps/web/public/assets/skills", "skills"],
  ["apps/web/public/images/background/bg.webp", "bg.webp"],
  ["apps/web/public/images/card", "cards"],
  ["docs/images", "shots"],
  ["assets/logo.png", "logo.png"],
  /* The only asset this film owns itself: background music. It lives in
     video/assets/ (committed) because there is no other source in the repo
     it could come from, and a regenerated result would not be the same. */
  ["video/assets/soundtrack.m4a", "soundtrack.m4a"],
];

await rm(PUBLIC, { recursive: true, force: true });
await mkdir(PUBLIC, { recursive: true });

for (const [from, to] of COPIES) {
  const src = path.join(ROOT, from);
  const dest = path.join(PUBLIC, to);
  await cp(src, dest, { recursive: true });
  console.log(`  ${from}  ->  public/${to}`);
}

console.log(`\nassets ready at ${path.relative(ROOT, PUBLIC)}/`);
