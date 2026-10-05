/**
 * Shared copy for the four ways into a match (docs/gameplay.mdx). The landing
 * page renders these as mode cards and adds its own per-card controls; other
 * surfaces can reuse the same title/description pair.
 */

import type { Locale } from "../locale.ts";

export const MODE_KEYS = ["quickMatch", "roomBrowser", "createRoom", "vsBot"] as const;

export type ModeKey = (typeof MODE_KEYS)[number];

export interface ModeCopy {
  readonly title: string;
  readonly desc: string;
}

export type ModeVocabulary = Readonly<Record<ModeKey, ModeCopy>>;

const en: ModeVocabulary = {
  quickMatch: {
    title: "Quick Match (VS Player)",
    desc: "Find an opponent instantly. Pick a player count, the draft auto-starts once the room fills up.",
  },
  roomBrowser: {
    title: "Open Rooms",
    desc: "Public rooms still waiting for players, join in one click.",
  },
  createRoom: {
    title: "Create Room",
    desc: "Set your own target player count, mode, and visibility.",
  },
  vsBot: {
    title: "VS Bot",
    desc: "Play solo against a bot, starts instantly, no lobby.",
  },
};

const ko: ModeVocabulary = {
  quickMatch: {
    title: "퀵 매치 (VS 플레이어)",
    desc: "상대를 바로 찾습니다. 인원수를 고르면 방이 가득 차는 순간 드래프트가 자동으로 시작됩니다.",
  },
  roomBrowser: {
    title: "공개 방",
    desc: "아직 플레이어를 기다리는 공개 방입니다. 클릭 한 번으로 참가하세요.",
  },
  createRoom: {
    title: "방 만들기",
    desc: "목표 인원, 모드, 공개 여부를 직접 설정합니다.",
  },
  vsBot: {
    title: "VS 봇",
    desc: "봇과 혼자 대결합니다. 로비 없이 바로 시작합니다.",
  },
};

export const modesVocabulary: Readonly<Record<Locale, ModeVocabulary>> = { en, ko };
