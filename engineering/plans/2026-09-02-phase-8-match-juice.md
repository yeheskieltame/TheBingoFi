# Phase 8 — Match Juice ("the app feels like a game") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the match (`apps/web` `/play`, lobby → draft → playing → finished) feel alive and game-like — the user's brief, 2026-09-02: keep the night/frost identity and add full game juice — without touching game logic: every animation and sound is a *reaction* to a server view change, never a prediction.

**Architecture:** A pure diff layer (`src/lib/juice.ts`) turns consecutive `MatchView`/`RoomPhase` snapshots into a list of juice events (`number_called`, `lines_completed`, `skill_pending`, `skill_resolved`, `turn_changed`, `match_won`, `phase_changed`); a small hook subscribes to `useRoom`'s state and fans those events out to CSS-class-based animations and to a zero-asset Web Audio synth (`src/lib/sfx.ts`). Components stay dumb; `useRoom`, the socket layer, the engine, the protocol, and the server are untouched.

**Tech Stack:** React 19, `motion` (already a dependency of `apps/web` — `AnimatePresence` for phase transitions, springs for draft/cards), CSS keyframes for the per-cell/per-letter effects, Web Audio API (no audio files), `node --test`.

## Design system (binding)

- **Palette/type unchanged:** night/frost/glacier as today; amber is reserved for the Nullify interrupt and, at 20% of the particle mix, the winner's burst (decided in the Task 4 review — the win is the one other moment hot enough to earn it); Baloo 2 display, Nunito body.
- **Motion vocabulary:** existing `daub-pop` 0.45s and `letter-pop` 0.5s cubic-bezier(0.34,1.56,0.64,1) stay canonical; new keyframes — `call-drop` 0.55s (the called-number chip drops + stamps, slight overshoot), `line-sweep` 0.65s (a frost gradient bar sweeps along the completed line), `card-slam` 0.4s (skill card lands at centre, 1.06 → 1 with a 4px shadow thump), `turn-pulse` 1.8s infinite (active player's ring breathes), `win-burst` 0.9s, `result-rise` (MatchResult already uses a motion spring — keep). Springs `{ stiffness: 120, damping: 20 }`. The five-line win sequence totals ≤ 2.5 s (letters cascade 5 × 120 ms stagger → burst → name grows → XP counts up).
- **Readability rules:** effects run ≤ 650 ms except ambient loops (turn-pulse, the existing `pulse-glow`); overlays are `pointer-events-none` and never cover a cell's digit at rest; the board's state must be correct the instant an animation is skipped (reduced motion) or interrupted.
- **Particles:** DOM nodes only (no canvas), ≤ 60, absolutely positioned in the result card, removed on animation end.
- **SFX (user-approved):** synthesized in `src/lib/sfx.ts` with plain oscillators/gain envelopes — call tick (short square blip), daub thock (low sine thump), letter chime (two-note triangle), nullify clash (detuned saw hit), win arpeggio (four ascending notes), lose fade (single low note). No files, total code ≤ ~120 lines. Default ON; the `AudioContext` is created/resumed only after the first user gesture; mute is a real button (aria-pressed) on the play page, persisted in `localStorage` (`try/catch`, default on when storage fails); volume master ≈ 0.15. Reduced motion does NOT mute sound (motion ≠ audio); the mute button is the only control.
- **Honesty rules (server-authoritative):** no fake countdowns. There is no turn deadline in `MatchView`, so the active turn gets a *pulse*, not a timer. The Nullify window ring MAY count down 15 s from `skill_pending` receipt because the server's window really is 15 s (`DEFAULT_NULLIFY_TIMEOUT_MS = 15_000`, `apps/server/src/realtime/server.ts:93`) — the code comment must label it an approximation (network skew), and the ring is decoration: the authoritative end remains the server's `skill_resolved`/state broadcast.

## Global Constraints

- Branch `phase-8/match-juice` from `main` (base `024520d`). Commit trailers: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P`.
- **`apps/web` only.** `packages/*`, `apps/server`, `apps/landing` untouched (imports from `@thebingofi/engine` — `LINES`, `countCompletedLines`, `LINES_TO_WIN`, `markedCellsFor` — and `@thebingofi/protocol` types are read-only consumption). No new dependencies.
- Game logic untouched: `useRoom.ts` may gain at most a read-only subscription point; socket emits, reducers, and validation stay byte-identical unless a review finds a bug.
- Pure logic (`juice.ts`, the schedulable parts of `sfx.ts`) lives in `src/lib` with `node --test` coverage (the suite currently at 53 must stay green and grow).
- Every user-visible string via `src/i18n/{en,ko}.ts` (dictionary test enforces parity); Korean polite formal, glossary terms (콜, 마킹, 라인, 스킬, 차지, Nullify/BINGO Latin).
- Reduced motion: every new animation/transition disabled in the same stylesheet block that defines it; `AnimatePresence` transitions collapse to instant; the game is fully playable with zero motion.
- Accessibility: no `aria-live` spam per cell (the existing semantics stay); the mute button and any new control keyboard-operable with visible focus.
- Gate per task: `pnpm turbo run lint typecheck test build --continue` (27/27), `pnpm format:check`, `pnpm lang:check`; report the web unit total. English-only code/comments.
- Verification of feel: VS Bot mode makes a full match playable locally without a second client — implementers record short Playwright videos (converted to GIF with ffmpeg) of the key moments for the controller's review, saved to the session scratchpad `visual/p8/`.

---

### Task 1: Foundation — juice event diff, SFX synth, BingoLetters fix, keyframes, copy

**Files:**
- Create: `src/lib/juice.ts`, `src/lib/juice.test.ts`, `src/lib/sfx.ts`, `src/lib/sfx.test.ts`
- Modify: `src/components/BingoLetters.tsx` (fix the letter-pop bug), `src/app/globals.css` (new keyframes + reduced-motion), `src/i18n/en.ts` + `ko.ts` (`sound.on`/`sound.off`/`sound.aria`, any new labels)

**Interfaces (produces):**
```ts
// src/lib/juice.ts — pure, no DOM
export type JuiceEvent =
  | { kind: "phase_changed"; from: RoomPhase | null; to: RoomPhase }
  | { kind: "number_called"; value: number; cellIndex: number | null /* on MY board */; byMe: boolean }
  | { kind: "cells_marked"; indexes: readonly number[] /* newly marked cells on MY board - calls, Ghost Call, Wild Daub, Cell Swap re-marks; ascending; emitted after the number_called events and before lines_completed; requires a board on both snapshots; un-marking emits nothing */ }
  | { kind: "lines_completed"; from: number; to: number; lineIndexes: readonly number[] /* newly completed, engine LINES order */ }
  | { kind: "turn_changed"; playerId: string; isMe: boolean }
  | { kind: "skill_pending"; effectType: string; byMe: boolean; awaitingMe: boolean }
  | { kind: "skill_resolved"; nullified: boolean }
  | { kind: "match_won"; winnerId: string; isMe: boolean };
export function diffJuice(prev: JuiceInputs | null, next: JuiceInputs): readonly JuiceEvent[];
// JuiceInputs = { phase, match: MatchView | null, myPlayerId } — line counts derived with
// engine countCompletedLines over the OWN board + calledSet + ghostNumbers + daubedCells,
// mirroring MatchBoard's markedCellsFor usage exactly.
export function newlyCompletedLineIndexes(prevMarks: readonly boolean[], nextMarks: readonly boolean[]): readonly number[];
// src/lib/sfx.ts
export type SfxName = "call" | "daub" | "letter" | "clash" | "win" | "lose";
export function createSfx(): { play(name: SfxName): void; setMuted(m: boolean): void; muted(): boolean; dispose(): void };
export const SFX_STORAGE_KEY = "thebingofi.sound";
```

- [ ] **Step 1 (TDD):** `juice.test.ts` — phase change emits once; a grown `calledNumbers` emits one `number_called` per new value in order, with `cellIndex` resolved against the own board and `byMe` from `currentTurnPlayerId` at the previous snapshot; line count 1→3 emits `lines_completed` with exactly the newly completed `lineIndexes`; `pendingSkill` appearing/disappearing emits pending/resolved (nullified when the skill vanished without effect — derive per the protocol's semantics and document the rule); `winnerId` appearing emits `match_won`; identical snapshots emit nothing; `prev = null` emits only `phase_changed` (no replay of history — joining mid-match must not fire 30 calls). Run → fail; implement (`juice.ts` ≤ 120 lines); pass.
- [ ] **Step 2:** `sfx.ts` — envelope/scheduling helpers pure and tested (`sfx.test.ts` covers the note tables and the mute/storage logic with a stubbed context factory); the Web Audio calls behind one `createSfx` factory that no test executes.
- [ ] **Step 3:** `BingoLetters.tsx` — the Phase 6 fix pattern: keep the derived `justLitFrom` in state (`setPoppedFrom(min(prev, lit))` alongside `setPrevLit`), so the committed render carries the pre-adjustment value and `animate-letter` actually applies. Comment cites the react.dev pitfall.
- [ ] **Step 4:** keyframes (`call-drop`, `line-sweep`, `card-slam`, `turn-pulse`, `win-burst`) + utility classes + the reduced-motion block extension; dictionary keys both locales.
- [ ] **Step 5:** gate + commit `feat(web): match-juice foundation — view-diff events, synth SFX, letter-pop fix, motion vocabulary`.

### Task 2: The Call — stamp, daub wiring, line sweep, ticker, turn pulse, phase transitions

**Files:** create `src/components/match/CallStamp.tsx`, `src/components/match/LineSweep.tsx`, `src/components/match/CallTicker.tsx`, `src/hooks/useJuice.ts` (subscribes to `useRoom` state, runs `diffJuice`, exposes the latest events + an sfx handle); modify `src/app/play/page.tsx` (mount the hook, `AnimatePresence` around the four phase sections, mute button), `src/components/MatchBoard.tsx` (daub driven by `cells_marked` events instead of render diffing - the chip/ticker come from `number_called`, per the Task 1 review ruling; `LineSweep` overlay positioned from engine `LINES` indexes over the CSS grid), `src/components/PlayerList.tsx` (`turn-pulse` ring on `currentTurnPlayerId`, small motion on join/leave).

- [ ] The signature: on `number_called`, a chip with the value drops over the board (`call-drop`), then the own cells named by `cells_marked` daub — and ONLY those: a `number_called` may arrive with no `cells_marked` at all (the cell was already ghost- or Wild-Daub-marked); the BINGO letter pop and the `letter` chime are keyed to `lines_completed` with `to > from` — a `from === to` swap gets the line sweep only, no pop, no chime (`animate-daub` + ripple) - which also covers a Ghost Call or Wild Daub, where there is no `number_called` at all; the last ~8 calls scroll in `CallTicker` (Geist Mono, oldest fades); opponents' letter rows tick via the existing compact `BingoLetters`. On `lines_completed`, `LineSweep` draws the frost sweep along each new line and the letter pops (now event-driven). `phase_changed` cross-fades sections (350 ms, `mode="wait"`); reduced motion = instant swap. Mute button (dictionary strings, `aria-pressed`, persisted).
- [ ] Gate + a VS Bot smoke: play a short bot match via Playwright (chromium, the local server needed — `apps/server` dev instance; if too heavy, a scripted DOM harness that feeds `useJuice` mock views is acceptable — say which), record `p8-call.gif` + `p8-lines.gif` to the scratchpad. Commit `feat(web): the call — stamp, ripple daub, line sweep, ticker, turn pulse, phase transitions`.

### Task 3: Skill hand, Nullify window, draft juice

**Files:** modify the in-match skill UI (wherever the loadout buttons render in `play/page.tsx`/`MatchBoard.tsx` — read first) into a card hand `src/components/match/SkillHand.tsx`; create `src/components/match/NullifyRing.tsx`; modify `src/components/DraftBoard.tsx`.

- [ ] Skill cards fan slightly at the bottom (own loadout only, charges as pips); playing one flies to the board centre and `card-slam`s, then resolves or enters the Nullify window; `NullifyRing` wraps the existing pending-skill banner with a 15 s depleting ring (comment: approximation; authority = server broadcast) + the existing `pulse-glow`; a nullified skill plays `clash` (card shatter = quick scale/rotate out). Draft: selected cell lifts (spring), swap animates both cells, shuffle cascades (≤ 400 ms total), "Lock board" stamps. All reduced-motion-safe, all strings from dictionaries.
- [ ] Gate + `p8-skill.gif`, `p8-draft.gif`. Commit `feat(web): skill hand, nullify ring, draft board juice`.

### Task 4: Win/lose sequence, SFX wiring, polish

**Files:** modify `src/components/MatchResult.tsx`, `src/hooks/useJuice.ts` (SFX at events: call→tick when not mine / thock+tick when mine daubs, letter chime, clash, win arpeggio, lose note), `play/page.tsx`.

- [ ] `match_won`: letters cascade to full BINGO (5 × 120 ms), `win-burst` + ≤ 60 DOM particles in the result card, winner name scales in, XP/season-points count up (from the values MatchResult already receives — read them; count-up 800 ms, `tabular-nums`); defeat: quiet dim + the winner's board moment stays readable. SFX wired exactly once per event (no double-fire on re-render; the hook must de-duplicate by event identity). Verify sound gating: no `AudioContext` before first gesture (console assertion in dev run).
- [ ] Gate + `p8-win.gif`, `p8-lose.gif`. Commit `feat(web): win and lose sequences, wired synth SFX`.

### Task 5: QA, acceptance, docs, PR

- [ ] Full gate incl. `pnpm install --frozen-lockfile`; web unit total reported; reduced-motion run (Playwright `reducedMotion: "reduce"`: play a bot match — zero running animations, game fully playable, sounds still gated by mute only); mobile pass at 390×844 and 768×1024 (the hand/ticker/stamp fit without overlap; screenshots); performance sanity (no layout thrash: the new effects are transform/opacity — spot-check with DevTools trace on one call turn); GIFs of every key moment for the controller review.
- [ ] Docs: `CLAUDE.md` test totals (web count), one Programme Status line (Phase 8, plan path, PR pending); PR body → scratchpad `phase-8-pr-body.md` (concept, event architecture, honesty rules, SFX design, totals, GIF list, follow-ups: other surfaces phase 2, native Korean review of new strings).
- [ ] Push `phase-8/match-juice`, open the PR against `main`.

## Self-review against the brief

- User approvals honoured: night/frost kept (no palette change); match-first scope; SFX included (synth, mute persisted). Concept correction recorded: no turn countdown (no server deadline) — active-turn pulse instead; Nullify ring justified by the server's real 15 s window.
- Non-negotiables: server authoritative (diff-reaction only, no optimistic marks); free-to-play copy untouched; en+ko for new strings; engine/protocol/server untouched; tests mandatory for the pure layers.
- Type consistency: `JuiceEvent`/`diffJuice`/`createSfx`/`SFX_STORAGE_KEY` defined in Task 1 and consumed unchanged in Tasks 2–4; component names introduced once each.
