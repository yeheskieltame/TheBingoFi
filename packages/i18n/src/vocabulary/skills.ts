/**
 * Shared skill copy - the one place the five skills are described in words.
 * Both the web dictionary and any future surface (landing site, store page,
 * catalog metadata) compose these instead of re-typing them, so a wording fix
 * lands everywhere at once.
 *
 * Skill NAMES stay Latin in every locale on purpose: they are product nouns
 * printed on the NFTs and in the on-chain catalog (see CLAUDE.md's naming
 * policy), so a Korean player looking at their collection sees the same words
 * the marketplace shows.
 */

import type { Locale } from "../locale.ts";

/** Mirrors the effectType constants in @thebingofi/engine's skills.ts. */
export const SKILL_EFFECT_TYPES = ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"] as const;

export type SkillEffectType = (typeof SKILL_EFFECT_TYPES)[number];

export interface SkillCopy {
  /** Latin in every locale - see the module doc. */
  readonly name: string;
  /** What the skill does, one sentence. */
  readonly effect: string;
  /** How the opponent answers it (or that they cannot). */
  readonly counter: string;
}

export type SkillVocabulary = Readonly<Record<SkillEffectType, SkillCopy>>;

const en: SkillVocabulary = {
  WILD_DAUB: {
    name: "Wild Daub",
    effect: "The number on the card is marked on your board right away.",
    counter: "Can be blocked by Nullify.",
  },
  DOUBLE_CALL: {
    name: "Double Call",
    effect: "Calls the card's number for everyone, then you still make your normal call.",
    counter: "Can be blocked by Nullify.",
  },
  GHOST_CALL: {
    name: "Ghost Call",
    effect: "The card's number marks only your board, and nobody can call it after that.",
    counter: "Can be blocked by Nullify.",
  },
  CELL_SWAP: {
    name: "Cell Swap",
    effect: "Moves the card's number to any cell you pick on your board.",
    counter: "Resolves immediately, nothing can block it.",
  },
  NULLIFY: {
    name: "Nullify",
    effect: "Cancels the skill an opponent just used and marks the card's number on your board.",
    counter: "Reaction only, it cannot be countered.",
  },
};

const ko: SkillVocabulary = {
  WILD_DAUB: {
    name: "Wild Daub",
    effect: "카드에 적힌 숫자가 내 보드에 바로 마킹됩니다.",
    counter: "Nullify로 막을 수 있습니다.",
  },
  DOUBLE_CALL: {
    name: "Double Call",
    effect: "카드의 숫자를 모두에게 부르고, 평소처럼 한 번 더 부릅니다.",
    counter: "Nullify로 막을 수 있습니다.",
  },
  GHOST_CALL: {
    name: "Ghost Call",
    effect: "카드의 숫자가 내 보드에만 마킹되고, 그 뒤로 아무도 부를 수 없습니다.",
    counter: "Nullify로 막을 수 있습니다.",
  },
  CELL_SWAP: {
    name: "Cell Swap",
    effect: "카드의 숫자를 내 보드의 원하는 칸으로 옮깁니다.",
    counter: "즉시 처리되므로 아무것도 막을 수 없습니다.",
  },
  NULLIFY: {
    name: "Nullify",
    effect: "상대가 방금 사용한 스킬을 무효로 만들고 카드의 숫자를 내 보드에 마킹합니다.",
    counter: "반응 전용 스킬이라 되받아칠 수 없습니다.",
  },
};

export const skillsVocabulary: Readonly<Record<Locale, SkillVocabulary>> = { en, ko };

function namesOf(vocabulary: SkillVocabulary): Readonly<Record<SkillEffectType, string>> {
  return {
    WILD_DAUB: vocabulary.WILD_DAUB.name,
    DOUBLE_CALL: vocabulary.DOUBLE_CALL.name,
    GHOST_CALL: vocabulary.GHOST_CALL.name,
    CELL_SWAP: vocabulary.CELL_SWAP.name,
    NULLIFY: vocabulary.NULLIFY.name,
  };
}

/** effectType -> display name, ready to drop into an app dictionary. */
export const skillEffectNames: Readonly<Record<Locale, Readonly<Record<SkillEffectType, string>>>> = {
  en: namesOf(en),
  ko: namesOf(ko),
};
