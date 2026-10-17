#!/usr/bin/env node
/**
 * Brand templates for social posts (BIN-14), rendered to PNG with Playwright.
 *
 *   pnpm social                      every skill spotlight (5 skills × en/ko) + both example frames
 *   pnpm social frame --kind desktop --title "Pick a mode" --shot path/to/screenshot.png
 *   pnpm social frame --kind phone   --title "Daily Challenge" --shot path/to/phone.png
 *
 * Skill names and effect lines come straight from the Learn page's dictionaries
 * (src/i18n), so a copy change there flows into the next render. Output goes to
 * scripts/social/out/ (gitignored). First run: `pnpm exec playwright install chromium`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { chromium } from "@playwright/test";

import { strings } from "../../src/i18n/index.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../..");
const out = path.join(here, "out");
const asset = (p) => pathToFileURL(path.join(web, p)).href;

const SKILLS = [
  ["WILD_DAUB", "wild-daub"],
  ["DOUBLE_CALL", "double-call"],
  ["GHOST_CALL", "ghost-call"],
  ["CELL_SWAP", "cell-swap"],
  ["NULLIFY", "nullify"],
];

const css = `
@font-face { font-family: Lilita; src: url(${asset("src/fonts/lilita-one-latin.woff2")}); }
@font-face { font-family: Nunito; src: url(${asset("src/fonts/nunito-latin-wght.woff2")}); font-weight: 200 1000; }
@font-face { font-family: Cinzel; src: url(${asset("src/fonts/cinzel-latin-wght.woff2")}); font-weight: 400 900; }
* { margin: 0; box-sizing: border-box; }
body { width: var(--w); height: var(--h); overflow: hidden; color: #F1F7FD;
  font-family: Nunito, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
  background: radial-gradient(ellipse 70% 60% at 50% 38%, #1E3450 0%, #0D1B2E 55%, #081221 100%); position: relative; }
.art { position: absolute; inset: 0; background: url(${asset("public/images/play-angel.webp")}) center 30% / cover; opacity: .16; filter: blur(2px); }
.frame { position: absolute; inset: 22px; border-radius: 28px; border: 2px solid rgb(246 196 83 / .55);
  box-shadow: inset 0 0 0 1px rgb(246 196 83 / .15), inset 0 0 80px rgb(246 196 83 / .08); }
.wordmark { position: absolute; top: 52px; left: 0; right: 0; text-align: center; font-family: Cinzel; font-weight: 700;
  letter-spacing: .42em; font-size: 22px; color: #F6C453; }
.url { position: absolute; bottom: 48px; left: 0; right: 0; text-align: center; font-weight: 700; font-size: 22px;
  letter-spacing: .06em; color: rgb(241 247 253 / .7); }
.gold { background: linear-gradient(180deg, #FFE7A6 0%, #F6C453 45%, #C9A24A 100%); -webkit-background-clip: text; color: transparent;
  filter: drop-shadow(0 4px 14px rgb(0 0 0 / .55)); }
.coin { position: absolute; width: 64px; opacity: .9; }
`;

const page = (w, h, body) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>:root{--w:${w}px;--h:${h}px}${css}</style></head>` +
  `<body><div class="art"></div><div class="frame"></div><div class="wordmark">THEBINGOFI</div>${body}` +
  `<div class="url">app.thebingofi.xyz</div></body></html>`;

/** Shrinks an element's font until its text fits on one line (the effect sentence). */
const fitOneLine = `for (const el of document.querySelectorAll('[data-fit]')) {
  let size = parseFloat(getComputedStyle(el).fontSize);
  el.style.whiteSpace = 'nowrap';
  while (el.scrollWidth > el.clientWidth && size > 18) el.style.fontSize = (size -= 1) + 'px';
}`;

function spotlight(name, effect, slug) {
  return page(
    1080,
    1080,
    `<img class="coin" src="${asset("public/images/bingo-coin.webp")}" style="top:120px;left:96px;transform:rotate(-14deg)">
     <img class="coin" src="${asset("public/images/bingo-coin.webp")}" style="top:150px;right:104px;width:48px;transform:rotate(12deg)">
     <div style="position:absolute;top:118px;left:0;right:0;display:flex;justify-content:center">
       <img src="${asset(`public/assets/skills/${slug}.png`)}" style="width:600px;height:600px;object-fit:cover;border-radius:36px;
         box-shadow:0 0 0 3px rgb(246 196 83 / .7),0 0 90px rgb(246 196 83 / .35),0 40px 70px rgb(0 0 0 / .6)">
     </div>
     <div class="gold" style="position:absolute;top:752px;left:0;right:0;text-align:center;font-family:Lilita;font-size:88px;line-height:1">${name}</div>
     <p data-fit style="position:absolute;top:872px;left:70px;right:70px;text-align:center;font-size:34px;font-weight:600;color:rgb(241 247 253 / .9)">${effect}</p>`,
  );
}

function frame(kind, title, shot) {
  const desktop = kind === "desktop";
  const [w, h] = desktop ? [1600, 900] : [1080, 1350];
  const slot = desktop
    ? `<div style="position:absolute;top:192px;left:50%;width:1070px;height:602px;transform:translateX(-50%);border-radius:28px;overflow:hidden;
         box-shadow:0 0 0 3px rgb(246 196 83 / .6),0 50px 90px rgb(0 0 0 / .65)">
         <img src="${shot}" style="width:100%;height:100%;object-fit:cover;object-position:top"></div>`
    : `<img src="${asset("public/images/angel.webp")}" style="position:absolute;bottom:90px;left:24px;width:300px;opacity:.95;filter:drop-shadow(0 20px 30px rgb(0 0 0 / .6))">
       <div style="position:absolute;top:224px;left:50%;width:450px;height:975px;transform:translateX(-50%);border-radius:56px;padding:14px;background:#081221;
         box-shadow:0 0 0 3px rgb(246 196 83 / .65),0 60px 100px rgb(0 0 0 / .7)">
         <img src="${shot}" style="width:100%;height:100%;object-fit:cover;object-position:top;border-radius:44px"></div>`;
  const titleTop = desktop ? 104 : 120;
  return [
    w,
    h,
    page(
      w,
      h,
      `<h1 data-fit class="gold" style="position:absolute;top:${titleTop}px;left:90px;right:90px;text-align:center;font-family:Lilita;font-weight:400;font-size:${desktop ? 60 : 64}px;line-height:1.1">${title}</h1>${slot}`,
    ),
  ];
}

async function render(browser, html, w, h, file) {
  const tmp = path.join(out, `.${path.basename(file, ".png")}.html`);
  writeFileSync(tmp, html);
  const tab = await browser.newPage({ viewport: { width: w, height: h } });
  await tab.goto(pathToFileURL(tmp).href);
  await tab.evaluate(() => document.fonts.ready);
  await tab.evaluate(fitOneLine);
  await tab.screenshot({ path: path.join(out, file) });
  await tab.close();
  console.log(path.relative(process.cwd(), path.join(out, file)));
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    kind: { type: "string", default: "desktop" },
    title: { type: "string" },
    shot: { type: "string" },
    out: { type: "string" },
  },
});

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  if (positionals[0] === "frame") {
    if (!values.title || !values.shot) throw new Error('frame needs --title "…" and --shot path/to/screenshot.png');
    const [w, h, html] = frame(values.kind, values.title, pathToFileURL(path.resolve(values.shot)).href);
    await render(browser, html, w, h, values.out ?? `frame-${values.kind}.png`);
  } else {
    for (const locale of ["en", "ko"]) {
      const t = strings[locale];
      for (const [effect, slug] of SKILLS) {
        await render(
          browser,
          spotlight(t.play.skills.effectNames[effect], t.learn.skills[effect], slug),
          1080,
          1080,
          `spotlight-${slug}-${locale}.png`,
        );
      }
    }
    for (const [kind, file] of [
      ["desktop", "example-play-desktop.png"],
      ["phone", "example-play-phone.png"],
    ]) {
      const [w, h, html] = frame(kind, strings.en.playHub.title, asset(`scripts/social/examples/play-${kind}.webp`));
      await render(browser, html, w, h, `frame-${file}`);
    }
  }
} finally {
  await browser.close();
}
