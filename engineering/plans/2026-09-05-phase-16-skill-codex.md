# Phase 16 Skill Codex Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Skill NFT gets its own deep-linkable page at `/market/[skillId]` — media stage (video-ready), story, how-to, strengths, counterplay, and the live sale — in en + ko.

**Architecture:** A server `page.tsx` (param parsing + `generateMetadata`) rendering a client `SkillCodexView` that reuses the existing market hooks for one id; all copy lives in a new `market.codex` dictionary section keyed by effectType with a generic fallback for future drops.

**Tech Stack:** Next 16 App Router dynamic route, existing wagmi/viem market hooks, HALL/BLACKOUT tokens + GILT ornament kit, node --test.

**Spec:** `engineering/specs/2026-09-05-skill-codex-design.md` — §2 anatomy, §3 copy rules, §4 tests are BINDING. The verbatim copy in Task 1 below is the binding copy (spec §3 delegates it here).

## Global Constraints

- UI copy en + ko only; code/comments English; `pnpm lang:check` must stay green (ko strings belong in `ko.ts` only).
- Skill names stay ENGLISH inside ko copy (ko.ts header rules). Never wagering/betting/money language anywhere (CLAUDE.md).
- Mechanical truth (engine `skills.ts`): CELL_SWAP has NO Nullify window; a nullified skill's charge stays spent; ghost numbers never enter shared `calledNumbers`; marks follow numbers after a swap; 1 skill per turn; max 2 per loadout. Copy contradicting the engine is a defect.
- Gold = frame/glory, arctic = action (gilt spec 2026-09-04 §1); `.gilt-edge` never on content boxes; `GiltFrame` as overlay inside `relative` containers.
- No new dependencies, no server/API/chain changes, no changes to existing dialog behavior beyond one added link.
- Both Next apps run Next.js 16 — in a client component under a dynamic route, `params` arrives as a Promise in the server page; await it there and pass the parsed number down as a prop.
- Tests: `node --test` style matching `apps/web`'s existing suites; run via `pnpm --filter @thebingofi/web test`.

---

### Task 1: `market.codex` dictionary (en + ko) + completeness tests

**Files:**
- Modify: `apps/web/src/i18n/en.ts` (inside the existing `market` section, add `codex`)
- Modify: `apps/web/src/i18n/ko.ts` (same shape, same place)
- Create: `apps/web/src/i18n/codex.test.ts`

**Interfaces (Task 2 consumes exactly this):**
- `strings[locale].market.codex` with shape:
  `{ openPage, backToMarket, storyTitle, howToTitle, strengthsTitle, counterTitle, modesNote, notFoundTitle, notFoundBody: string; fallback: CodexEntry; entries: Record<string, CodexEntry> }`
  where `CodexEntry = { story: string; howTo: readonly string[]; strengths: readonly string[]; counter: string }`.
- Follow the file's existing typing pattern (ko satisfies en's shape; the existing `dictionary.test.ts` key-parity test must keep passing). If `entries`' index signature fights the dictionary's exact-shape typing, type `entries` as `Readonly<Record<string, CodexEntry>>` in both locales identically.

- [ ] **Step 1: en.ts — add `codex` to `market` verbatim:**

```ts
codex: {
  openPage: "Open codex page",
  backToMarket: "Back to marketplace",
  storyTitle: "Story",
  howToTitle: "How to use",
  strengthsTitle: "Strengths",
  counterTitle: "Counterplay",
  modesNote: "Skills work in Standard and Ranked matches. Casual is always skill-free.",
  notFoundTitle: "No such page in the codex",
  notFoundBody: "This skill id isn't in the catalog (yet). New drops get their page the moment they're registered.",
  fallback: {
    story: "A new page of the codex is still being written. This skill's story arrives with its drop.",
    howTo: [
      "Add it to your loadout before a Standard or Ranked match.",
      "Play it on your turn and follow its prompt.",
      "Watch the Nullify window if one opens.",
    ],
    strengths: [
      "Every skill in the codex bends one rule of the hall.",
      "Limited charges make timing the real skill.",
      "Owning it is permanent - using it well is the game.",
    ],
    counter: "Check the match log - every skill teaches its own counterplay.",
  },
  entries: {
    WILD_DAUB: {
      story:
        "Every caller in the hall obeys the draw - except a dauber carrying this. The Wild Daub is the oldest trick in TheBingoFi: a thumb pressed onto a cell no number ever named. For years the referees argued; the codex finally allowed it - one press per match, for anyone bold enough to carry it.",
      howTo: [
        "Add Wild Daub to your loadout before a Standard or Ranked match (2 skill slots, 1 charge).",
        "On your turn, play the card and pick any unmarked cell on your own board.",
        "Survive the Nullify window: any opponent holding Nullify may cancel the daub (your charge stays spent either way).",
        "The cell is marked instantly - no number needs to be called, and the mark counts toward lines just like a called one.",
      ],
      strengths: [
        "Closes a 4-of-5 line on demand - the cleanest finisher in the game.",
        "Ignores the call history completely: a dead cell becomes a live one.",
        "Its mere presence makes opponents hoard Nullify and warp their loadouts.",
      ],
      counter: "Nullify cancels it. Time it for when every opposing Nullify charge is already spent.",
    },
    DOUBLE_CALL: {
      story:
        "Tempo is the hall's hidden currency, and the Double Call spends it all at once: two numbers named in a single breath. The crowd loves the sound. Opponents dread the silence just before it.",
      howTo: [
        "Add Double Call to your loadout before a Standard or Ranked match (1 charge).",
        "Play it on your turn, before calling.",
        "If no one Nullifies it, you call two numbers this turn instead of one.",
        "Both calls are real calls: they mark every board in the room, yours and theirs.",
      ],
      strengths: [
        "Doubles your tempo for a turn - two steps toward your lines at once.",
        "Fills two different lines' missing numbers in a single turn.",
        "Turns a losing race into a photo finish.",
      ],
      counter: "Nullify cancels it - and both calls also mark your opponents' boards, so pick numbers that help you more than them.",
    },
    GHOST_CALL: {
      story:
        "Some numbers are whispered, not called. A Ghost Call slips past every other board in the room - only yours hears it. The caller's lips move, the hall stays silent, and one mark appears where no one else can follow.",
      howTo: [
        "Add Ghost Call to your loadout before a Standard or Ranked match (1 charge).",
        "Play it on your turn, before calling.",
        "If no one Nullifies it, your next call this turn marks ONLY your own board.",
        "The number never enters the shared call list - opponents get nothing from your turn.",
      ],
      strengths: [
        "Pure selfish value: you advance, opponents gain nothing.",
        "Safely takes a number that would have completed lines for the whole room.",
        "Invisible progress - opponents can't read your board from the call list.",
      ],
      counter: "Nullify cancels it, and the ghosted number stays available for anyone to call normally later.",
    },
    CELL_SWAP: {
      story:
        "The draft locks your board - unless you kept the architect's pencil. Cell Swap redraws fate mid-match: two of your cells trade places, and a dead corner becomes a live line. It happens too fast for anyone to object. Literally: no skill in the codex can interrupt it.",
      howTo: [
        "Add Cell Swap to your loadout before a Standard or Ranked match (1 charge).",
        "Play it on your turn and pick two of your own cells.",
        "They swap instantly - there is no Nullify window; it cannot be cancelled.",
        "Marks follow the numbers: an already-called number is still marked in its new cell.",
      ],
      strengths: [
        "The only active skill Nullify cannot touch - it always resolves.",
        "Moves an already-marked number into the line where it works hardest.",
        "Can complete a line - and win - the instant it resolves.",
      ],
      counter: "None. The codex lists its counter as '-'. The only defense is winning first.",
    },
    NULLIFY: {
      story:
        "The loudest play in the hall is a quiet no. Nullify is carried, not cast - a counter held in reserve that erases an opponent's masterpiece the moment it is declared. Only ten copies exist. Most players will never hold one.",
      howTo: [
        "Add Nullify to your loadout before a Standard or Ranked match (1 charge).",
        "You never play it on your own turn - it waits.",
        "When an opponent uses Wild Daub, Double Call, or Ghost Call, a window opens for you.",
        "Cancel to spend your charge and erase their skill (their charge stays spent too) - or pass and keep yours.",
      ],
      strengths: [
        "Hard-counters three of the four active skills.",
        "Passing costs nothing: the threat alone changes how opponents play.",
        "Trades one-for-one, but always on your terms and your timing.",
      ],
      counter: "Cell Swap resolves too fast for it, and a spent Nullify protects no one - spend it on the play that matters.",
    },
  },
},
```

- [ ] **Step 2: ko.ts — same shape, verbatim:**

```ts
codex: {
  openPage: "코덱스 페이지 열기",
  backToMarket: "마켓플레이스로 돌아가기",
  storyTitle: "스토리",
  howToTitle: "사용 방법",
  strengthsTitle: "강점",
  counterTitle: "카운터플레이",
  modesNote: "스킬은 Standard와 Ranked 매치에서만 작동합니다. Casual은 언제나 스킬 없이 진행됩니다.",
  notFoundTitle: "코덱스에 없는 페이지입니다",
  notFoundBody: "이 스킬 ID는 아직 카탈로그에 없습니다. 새 스킬은 등록되는 순간 자기 페이지가 생깁니다.",
  fallback: {
    story: "코덱스의 새 페이지가 아직 쓰이는 중입니다. 이 스킬의 스토리는 드롭과 함께 도착합니다.",
    howTo: [
      "Standard 또는 Ranked 매치 시작 전에 로드아웃에 장착하세요.",
      "내 턴에 사용하고 안내를 따르세요.",
      "Nullify 윈도우가 열리면 주의하세요.",
    ],
    strengths: [
      "코덱스의 모든 스킬은 홀의 규칙 하나를 구부립니다.",
      "차지가 제한되어 있어 진짜 실력은 타이밍입니다.",
      "소유는 영원하지만, 잘 쓰는 것이 곧 게임입니다.",
    ],
    counter: "매치 로그를 보세요 - 모든 스킬은 자기만의 카운터플레이를 가르쳐 줍니다.",
  },
  entries: {
    WILD_DAUB: {
      story:
        "홀의 모든 콜러는 뽑힌 숫자를 따릅니다 - 이 카드를 쥔 다우버만 빼고요. Wild Daub은 TheBingoFi에서 가장 오래된 기술입니다. 어떤 숫자로도 불린 적 없는 셀 위에 눌러 찍는 도장 하나. 심판들이 몇 년을 다퉜지만, 코덱스는 결국 허락했습니다 - 매치당 단 한 번, 그것을 지닐 만큼 대담한 이에게만.",
      howTo: [
        "Standard 또는 Ranked 매치 시작 전에 Wild Daub을 로드아웃에 장착하세요 (스킬 슬롯 2칸, 차지 1회).",
        "내 턴에 카드를 사용하고, 내 보드에서 아직 마킹되지 않은 셀 하나를 고르세요.",
        "Nullify 윈도우를 버텨야 합니다: Nullify를 가진 상대가 취소할 수 있습니다 (취소돼도 차지는 소모됩니다).",
        "셀이 즉시 마킹됩니다 - 숫자가 불릴 필요 없이, 일반 마킹과 똑같이 라인에 인정됩니다.",
      ],
      strengths: [
        "5칸 중 4칸 찬 라인을 원하는 순간에 끝내는, 게임에서 가장 깔끔한 마무리.",
        "콜 히스토리를 완전히 무시합니다: 죽은 셀이 살아납니다.",
        "존재만으로 상대가 Nullify를 아끼게 만들어 로드아웃을 비틀어 놓습니다.",
      ],
      counter: "Nullify에 취소됩니다. 상대의 Nullify 차지가 모두 소모된 뒤를 노리세요.",
    },
    DOUBLE_CALL: {
      story:
        "템포는 홀의 숨은 화폐이고, Double Call은 그것을 한 번에 씁니다. 한 호흡에 불리는 두 개의 숫자. 관중은 그 소리를 사랑하지만, 상대는 그 직전의 정적을 두려워합니다.",
      howTo: [
        "Standard 또는 Ranked 매치 시작 전에 Double Call을 로드아웃에 장착하세요 (차지 1회).",
        "내 턴에, 콜하기 전에 사용하세요.",
        "아무도 Nullify하지 않으면 이번 턴에 숫자를 하나가 아니라 두 개 콜합니다.",
        "두 콜 모두 진짜 콜입니다: 내 보드와 상대 보드 전부에 마킹됩니다.",
      ],
      strengths: [
        "한 턴의 템포가 두 배 - 내 라인을 향해 두 걸음.",
        "서로 다른 두 라인의 마지막 숫자를 한 턴에 채울 수 있습니다.",
        "지고 있던 레이스를 접전으로 되돌립니다.",
      ],
      counter: "Nullify에 취소됩니다 - 그리고 두 콜은 상대 보드에도 마킹되니, 상대보다 나에게 더 이득인 숫자를 고르세요.",
    },
    GHOST_CALL: {
      story:
        "어떤 숫자는 불리지 않고 속삭여집니다. Ghost Call은 홀의 다른 모든 보드를 지나쳐 오직 내 보드에만 닿습니다. 콜러의 입술은 움직이는데 홀은 조용하고, 아무도 따라올 수 없는 곳에 마킹 하나가 새겨집니다.",
      howTo: [
        "Standard 또는 Ranked 매치 시작 전에 Ghost Call을 로드아웃에 장착하세요 (차지 1회).",
        "내 턴에, 콜하기 전에 사용하세요.",
        "아무도 Nullify하지 않으면, 이번 턴의 다음 콜이 오직 내 보드에만 마킹됩니다.",
        "그 숫자는 공유 콜 목록에 오르지 않습니다 - 상대는 내 턴에서 아무것도 얻지 못합니다.",
      ],
      strengths: [
        "순수한 이기적 가치: 나는 전진하고 상대는 아무것도 얻지 못합니다.",
        "온 방의 라인을 완성시켜 줄 위험한 숫자를 나만 안전하게 가져갑니다.",
        "속삭임은 보이지 않는 전진입니다 - 상대는 콜 목록만 봐서는 내 보드를 읽을 수 없습니다.",
      ],
      counter: "Nullify에 취소되고, 고스트된 숫자는 이후 누구든 평범하게 콜할 수 있습니다.",
    },
    CELL_SWAP: {
      story:
        "드래프트가 끝나면 보드는 잠깁니다 - 설계자의 연필을 몰래 남겨둔 사람만 빼고요. Cell Swap은 매치 중에 운명을 다시 그립니다: 내 셀 두 개가 자리를 바꾸고, 죽어 있던 구석이 살아 있는 라인이 됩니다. 너무 빨라서 아무도 항의할 수 없습니다. 말 그대로요 - 코덱스의 어떤 스킬도 이것을 막지 못합니다.",
      howTo: [
        "Standard 또는 Ranked 매치 시작 전에 Cell Swap을 로드아웃에 장착하세요 (차지 1회).",
        "내 턴에 사용하고 내 보드의 셀 두 개를 고르세요.",
        "즉시 자리가 바뀝니다 - Nullify 윈도우가 없어서 취소가 불가능합니다.",
        "마킹은 숫자를 따라갑니다: 이미 불린 숫자는 새 자리에서도 그대로 마킹 상태입니다.",
      ],
      strengths: [
        "Nullify가 건드릴 수 없는 유일한 액티브 스킬 - 반드시 발동합니다.",
        "이미 마킹된 숫자를 가장 가치 있는 라인 위로 옮깁니다.",
        "발동하는 그 순간 라인을 완성해 승리할 수도 있습니다.",
      ],
      counter: "없습니다. 코덱스의 카운터 항목엔 '-'라고 적혀 있습니다. 유일한 방어는 먼저 이기는 것뿐입니다.",
    },
    NULLIFY: {
      story:
        "홀에서 가장 큰 플레이는 조용한 '아니오'입니다. Nullify는 시전하는 것이 아니라 지니는 것입니다 - 상대의 걸작이 선언되는 그 순간 지워버리는, 예비로 쥐고 있는 카운터. 세상에 단 열 장뿐입니다. 대부분의 플레이어는 평생 한 장도 쥐어보지 못합니다.",
      howTo: [
        "Standard 또는 Ranked 매치 시작 전에 Nullify를 로드아웃에 장착하세요 (차지 1회).",
        "내 턴에는 절대 사용하지 않습니다 - 기다리는 스킬입니다.",
        "상대가 Wild Daub, Double Call, Ghost Call을 사용하면 나에게 윈도우가 열립니다.",
        "취소를 선택하면 내 차지를 써서 상대 스킬을 지웁니다 (상대 차지도 그대로 소모됩니다) - 패스하면 차지를 지킵니다.",
      ],
      strengths: [
        "네 개의 액티브 스킬 중 셋을 정면으로 카운터합니다.",
        "패스는 공짜입니다: 존재한다는 위협만으로 상대의 플레이가 바뀝니다.",
        "1대1 교환이지만, 언제나 내 타이밍과 내 조건으로 이뤄집니다.",
      ],
      counter: "Cell Swap은 너무 빨라 잡을 수 없고, 이미 쓴 Nullify는 아무도 지켜주지 못합니다 - 정말 중요한 플레이에 쓰세요.",
    },
  },
},
```

- [ ] **Step 3: `codex.test.ts`** — node --test, following `dictionary.test.ts`'s import style:
  - For each locale and each engine constant (`WILD_DAUB, DOUBLE_CALL, GHOST_CALL, CELL_SWAP, NULLIFY` imported from `@thebingofi/engine`): an entry exists; `story` and `counter` are non-empty; `howTo.length >= 3`; `strengths.length >= 3`.
  - `fallback` passes the same shape checks in both locales.
  - For every entry and every string field/array element: `en` and `ko` values differ (catches untranslated paste). Compare per-path (same entry, same index).
  - The shared keys (`openPage`…`notFoundBody`) are non-empty in both locales and differ between locales.
- [ ] **Step 4: Verify** — `pnpm --filter @thebingofi/web test` (all green incl. existing `dictionary.test.ts`), `pnpm --filter @thebingofi/web typecheck lint`, `pnpm format:check`, `pnpm lang:check`.
- [ ] **Step 5: Commit** — `feat(web): market.codex dictionary (en+ko) + completeness tests`

---

### Task 2: Codex route, view, and market links

**Files:**
- Create: `apps/web/src/app/market/[skillId]/page.tsx`
- Create: `apps/web/src/components/SkillCodexView.tsx`
- Modify: `apps/web/src/components/SkillMarketCard.tsx` (one codex link)
- Modify: `apps/web/src/components/SkillDetail.tsx` (one codex link)
- Modify: `apps/web/README.md` (component rows), plus test-total lines in `CLAUDE.md` / `README.md` / `apps/web/README.md` if counts changed
- Test: extend `codex.test.ts` OR create `apps/web/src/lib/skillIdParam.test.ts` for the param parser (see Step 1)

**Interfaces:**
- Consumes Task 1's `strings[locale].market.codex` exactly as specified there.
- Produces: `parseSkillIdParam(raw: string): number | null` in `apps/web/src/lib/skillIdParam.ts` — returns a positive safe integer or null (`"3"` → 3; `"0"`, `"-1"`, `"abc"`, `"1.5"`, `"1e3"`, 16-digit strings → null). Kept in `lib/` so it is unit-testable without React.

- [ ] **Step 1: Param parser + test.** `parseSkillIdParam` as above (`/^[0-9]{1,9}$/` then `Number`, reject `< 1`); node --test cases for the examples listed. Commit separately or together with Step 2.
- [ ] **Step 2: Server page.** `apps/web/src/app/market/[skillId]/page.tsx`:

```tsx
import { notFound } from "next/navigation";

import SkillCodexView from "@/components/SkillCodexView";
import { parseSkillIdParam } from "@/lib/skillIdParam";

interface Props {
  readonly params: Promise<{ skillId: string }>;
}

export async function generateMetadata({ params }: Props) {
  const { skillId } = await params;
  const id = parseSkillIdParam(skillId);
  return { title: id === null ? "Skill Codex" : `Skill #${id} — Codex` };
}

export default async function SkillCodexPage({ params }: Props) {
  const { skillId } = await params;
  const id = parseSkillIdParam(skillId);
  if (id === null) notFound();
  return <SkillCodexView skillId={id} />;
}
```

- [ ] **Step 3: `SkillCodexView` (client).** Data plumbing copied from `market/page.tsx`'s pattern but for ONE id: `useSkillCatalog()` then `entry = catalog?.find(e => e.skillId === skillId)`; `useSkillOwnership(wallet.address, [skillId])`, `useMarketplaceSales([skillId])`, `useSkillPrices([skillId])`, `useSkillMetadata([skillId])`, `useBuySkill()`, `useWallet()`. Then, per spec §2's anatomy, top to bottom:
  1. Back link (`codex.backToMarket`) → `/market`.
  2. Media stage: `relative` card (`bg-card card-lit rounded-3xl`), `GiltFrame` overlay, large `SkillMedia` (`aspect-[344/568]` portrait on desktop grid left column, like SkillDetail's stage but page-scale: `sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]`).
  3. Identity: `font-regal text-gilt` display name (metadata name ?? effectNames ?? effectType), `#id`, `SkillTierBadge` (from `tierForMaxSupply(sale.maxSupply)`), stat strip using existing `market.charges/cooldown/maxPerLoadout/rarity` labels.
  4. Story section (`codex.storyTitle` + `entry` story): codexEntry = `t.codex.entries[effectType] ?? t.codex.fallback`.
  5. How to use: `<ol>` of `howTo` steps, then `codex.modesNote` as a muted footnote.
  6. Strengths: `<ul>` of `strengths`; then `codex.counterTitle` + `counter` line (visually distinct, muted).
  7. Live sale: price gilt numeral + base-price strikethrough when discounted + stock + you-own + `AmountStepper` + `GiltButton` buy + explorer link + connect prompt + refund note + success/error rows — the EXACT wiring of `SkillDetail.tsx` (copy its gating: `canBuy`, `soldOut`, statuses; same i18n keys). Buy calls `buy.buy(skillId, amount, price)` the way `market/page.tsx` does — read its `handleBuy` and mirror it for one id.
  - Loading state: catalog loading → `SkillCardSkeleton`-style shells; catalog loaded but id absent → `codex.notFoundTitle/notFoundBody` + back link (calm state, no crash).
  - a11y: sections are `<section>` with heading hierarchy `h1` (name) then `h2`s; decorative ornament stays `aria-hidden`.
- [ ] **Step 4: Links in.** `SkillMarketCard`: a small `Link` (`next/link`) with `t.codex.openPage` near the existing "view details" affordance — do NOT change the card's existing onClick/dialog contract. `SkillDetail`: same link under the stats grid. Both `/market/${skillId}`.
- [ ] **Step 5: README + totals.** `apps/web/README.md`: rows for `app/market/[skillId]/page.tsx`, `SkillCodexView`, `lib/skillIdParam.ts`; refresh test totals lines (CLAUDE.md "Verify" totals, root README, apps/web README) with the real new counts.
- [ ] **Step 6: Verify.** `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm format:check`, `pnpm lang:check`, then `pnpm turbo run build --filter @thebingofi/web`. Dev-server visual pass (Playwright ok): `/market/1` … `/market/5` at 390/1024/1440 in en AND ko (ko lines wrap, nothing clips), `/market/999` calm not-found, `/market/abc` → 404. Screenshot-eyeball at least `/market/5` (Nullify) before claiming done.
- [ ] **Step 7: Commit** — `feat(web): skill codex pages at /market/[skillId]`

---

### Final verification (before the whole-branch review)

- Full gates: `pnpm turbo run lint typecheck test build`, `pnpm format:check`, `pnpm lang:check`.
- Grep the branch diff for changed handlers/semantics in SkillMarketCard/SkillDetail — only additive links allowed.
- Copy audit against engine truth (Global Constraints list) — one pass re-reading both locales' entries.
