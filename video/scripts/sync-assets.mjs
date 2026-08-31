/**
 * Menyalin aset yang dipakai film dari sumber aslinya ke `video/public/`
 * (folder yang di-serve Remotion lewat `staticFile()`).
 *
 * Disalin, bukan di-commit dua kali: `video/public/` ada di .gitignore.
 * Sumbernya tetap satu - artwork NFT dan background hidup di `apps/web/public/`,
 * screenshot hidup di `docs/images/`. Kalau salah satu diganti, jalankan
 * `npm run assets` (atau cukup `npm run dev`, ia jalan otomatis lewat predev)
 * dan film ikut terbarui tanpa perlu menyunting apa pun di sini.
 */

import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.join(HERE, "..");
const ROOT = path.join(VIDEO, "..");
const PUBLIC = path.join(VIDEO, "public");

/** [dari (relatif ke root repo), ke (relatif ke video/public)] */
const COPIES = [
  ["apps/web/public/assets/skills", "skills"],
  ["apps/web/public/images/background/bg.webp", "bg.webp"],
  ["apps/web/public/images/card", "cards"],
  ["docs/images", "shots"],
  ["assets/logo.png", "logo.png"],
  /* Satu-satunya aset milik film ini sendiri: musik latar. Ia tinggal di
     video/assets/ (ikut di-commit) karena tidak ada sumber lain di repo yang
     bisa jadi asalnya, dan hasil generate ulang tidak akan sama. */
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

console.log(`\naset siap di ${path.relative(ROOT, PUBLIC)}/`);
