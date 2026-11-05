# @thebingofi/engine

Pure, dependency-free TypeScript: the authoritative bingo rules and the helpers built on them.
Every function is a pure transformation over plain immutable values; nothing here performs I/O.
Depends only on `@thebingofi/i18n` for the `LocalizedText` type - equally pure.

| Export | Contents |
| --- | --- |
| `@thebingofi/engine` | `board.ts` (5×5 board, validation), `lines.ts` (12 winning lines, skill-aware marking), `match.ts` (turn-based match state machine, win detection), `skills.ts` (Wild Daub, Double Call, Ghost Call, Cell Swap, Nullify) |
| `@thebingofi/engine/bot` | VS Bot AI, 10 epsilon-greedy difficulty levels, sees only public information |
| `@thebingofi/engine/daily` | Daily Challenge: seeded call sequence, solo simulation, scoring |
| `@thebingofi/engine/quest` | Data-driven quest evaluation over `GameEvent`s derived from match transitions |
| `@thebingofi/engine/names` | The display-name rule (`checkNickname`) and the word filter (`cleanText`, blocked and reserved names) |

Tests: `pnpm --filter @thebingofi/engine test` (`node --test`, colocated `*.test.ts`).
Consumed by `apps/server` (authoritative execution) and `apps/web` (board validation, cell marking, constants).
