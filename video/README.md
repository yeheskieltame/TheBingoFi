# video/ — TheBingoFi intro film

A 63-second intro film (1920x1080, 30fps) built with
[Remotion](https://remotion.dev): React rendered into frames, so the whole film
is code rather than an editor project file only one person can open.

Deliberately STANDALONE, outside the pnpm workspace (`pnpm-workspace.yaml`
only covers `apps/*` and `packages/*`). The reason is practical: Railway runs
`pnpm install --frozen-lockfile` and would fail if the lockfile mentioned a
package that is not part of the upload. This folder has its own
`node_modules/` and `package-lock.json`, and is already excluded through
`.railwayignore`.

## Running it

```bash
cd video
npm install

npm run dev        # opens Remotion Studio (preview + timeline scrubbing)
npm run render     # -> out/thebingofi-intro.mp4  (~2 minutes, ~65 MB)
npm run still -- --frame=518   # a single frame, for a quick check
npm run typecheck
```

The render uses CRF 20: safe to play on a big screen during a pitch and to
upload to YouTube/Drive. If you need a copy small enough to send over chat,
compress it separately instead of lowering the quality of the master:

```bash
ffmpeg -i out/thebingofi-intro.mp4 -crf 27 -preset slow out/share.mp4
```

> **Node 22 or 24, not Node 25+.** Remotion's bundler loads `typescript`
> through CommonJS, and TypeScript 7 no longer exports `typescript.sys` on that
> path, so bundling fails before a single frame is rendered. That is why
> `typescript` here is pinned to `^5`. If someone bumps it to 7, the render
> dies with `Cannot read properties of undefined (reading 'readFile')`.

## Assets

No image assets are stored in this folder. `npm run assets` (which runs
automatically before `dev` and `render`) copies them from their original
sources:

| Source | Destination | Contents |
| --- | --- | --- |
| `apps/web/public/assets/skills/` | `public/skills/` | the NFT artwork of the 5 skills |
| `apps/web/public/images/background/bg.webp` | `public/bg.webp` | the app background art |
| `apps/web/public/images/card/` | `public/cards/` | the mode card art |
| `docs/images/` | `public/shots/` | product screenshots |
| `assets/logo.png` | `public/logo.png` | the logo |
| `video/assets/soundtrack.m4a` | `public/soundtrack.m4a` | the background music (65 seconds) |

So when the artwork or the screenshots are updated, the film updates with them
without editing anything in `src/`. `public/` and `out/` are in `.gitignore`.

Contract addresses are NOT restated here: `scenes/ChainScene.tsx` imports
`contracts/deployments/91342.json` directly, the same file the server and the
frontend read. Redeploy the contracts and the addresses in the video are
correct by themselves.

The colors and fonts in `src/theme.ts` copy `apps/web/src/app/globals.css` and
`apps/web/src/app/layout.tsx`. When the web theme changes, change them here
too.

## How the film is put together

It is not a set of clips stitched end to end. Every chapter (apart from the
hook and the closing card) lives side by side on ONE 8400x4200 canvas, and
what moves is the camera.

```
                        [ Title ]
                            |
   [ Turn ] ---------- [ Skills ] ---------- [ Chain ]
                            |
                        [ Social ]
```

- `timeline.ts` — the single source of timing and coordinates. Each chapter's
  frame window and each station's center point live here.
- `camera/path.ts` — the camera path, built FROM the numbers in `timeline.ts`.
  Stretch one chapter and the camera shifts along with it.
- `camera/Camera.tsx` — pans and scales the world. The scale is interpolated in
  logarithmic space; linear interpolation makes the zoom feel like it shoots
  off at the start and then gets stuck at the end.
- `Intro.tsx` — assembles everything. Each station is mounted from its start
  frame until the end of the film (not until its chapter ends), so that the
  pull-back shot at second 53 reveals the whole map instead of an empty stage.

A consequence worth remembering while editing: **the station layout and the
camera path are tied to each other.** Widening a station's content can push it
past the edge of the frame at the point where the camera stops. If you change
one of them, render a single frame at the related stop and look at the result.

## Two visual languages, and why they stay apart

The film uses TWO styles that are deliberately never mixed:

- **Narrative chrome** (stamps, chapter tags, narration boxes, annotation
  panels) is comic/game styled: clipped corners, thick ink lines, hard
  shadows with no blur, dot rasters, signboard lettering. All of it lives in
  `components/Comic.tsx`.
- **Product elements** (the board, the turn pill, the NFT cards, the
  screenshots) are NOT styled. They all show an app that really exists and
  that the viewer can open.

The rule in one sentence: if the viewer can find it on thebingofi.vercel.app,
it appears as it is. If it is narration about the product, it is comic styled.
Styling the former would promise a look the viewer will not find when they
open the site.

The first version used rounded pills with soft shadows for its chrome, and
that was wrong: that shape is the language of web components, and inside a
video it reads immediately as a generic template.

## Music

`assets/soundtrack.m4a`, 65 seconds, made with Higgsfield (Sonilo Music) for
this project. It is the only asset the film owns itself, so it is committed —
no other source in the repo could produce it, and regenerating would not yield
the same track.

Its volume is curved in `Intro.tsx` rather than set flat: it rises from zero,
settles to 0.42 over the closing card, then hits zero right before the last
frame. The track is deliberately 2 seconds longer than the film so it can be
FADED OUT instead of cut mid-note.

To replace it, overwrite that file (65 seconds or longer) and run
`npm run assets && npm run render`.
