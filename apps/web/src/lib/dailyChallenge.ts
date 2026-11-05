/**
 * "Beat my Daily" links. Everyone plays the same call sequence each day, so a
 * friend can face exactly the result you got: the link carries your name,
 * the day's number, your score, your calls to BINGO and the cells of your
 * complete lines (a 25-bit mask - positions only, never numbers, so it
 * spoils nothing). Plain query params, no server round-trip.
 * // ponytail: the link is unsigned; it only ever powers a bragging banner, never points or rewards.
 * It still unfurls on our domain, so parseChallenge drops any result the game cannot produce.
 */

import { LINES, LINES_TO_WIN } from "@thebingofi/engine";
import { challengeNumber, challengeScore } from "@thebingofi/engine/daily";
import { checkNickname } from "@thebingofi/engine/names";

export interface DailyChallenge {
  readonly nickname: string;
  readonly number: number;
  readonly score: number;
  readonly calls: number;
  /** markedAtBingo as a bitmask, cell 0 = bit 0. */
  readonly mask: number;
}

const FULL_MASK = 2 ** 25 - 1;

export function maskOf(marked: readonly boolean[]): number {
  return marked.reduce((mask, on, i) => (on ? mask + 2 ** i : mask), 0);
}

export function cellsOf(mask: number): boolean[] {
  return Array.from({ length: 25 }, (_, i) => Math.floor(mask / 2 ** i) % 2 === 1);
}

/** The query string (without "?") for a challenge link. */
export function challengeQuery(challenge: DailyChallenge): string {
  return new URLSearchParams({
    vs: challenge.nickname,
    d: String(challenge.number),
    s: String(challenge.score),
    c: String(challenge.calls),
    m: String(challenge.mask),
  }).toString();
}

const int = (value: string | null, min: number, max: number): number | undefined => {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n >= min && n <= max ? n : undefined;
};

/**
 * The name as a link may show it: only one the server would take as a nickname
 * (the shared rule in @thebingofi/engine/names: 24 characters at most, nothing
 * hidden, no look-alikes, blocked words or staff and bot names), tidied the same
 * way. Anything else is "", so a forged name turns the link into a plain invite.
 */
function cleanName(raw: string | null, trusted = false): string {
  const check = checkNickname(raw ?? "", trusted);
  return "nickname" in check ? check.nickname : "";
}

/**
 * True when the game could have produced this result: BINGO is 5 complete lines, every
 * marked cell took one call, and the score follows from the calls.
 */
function possible(score: number, calls: number, mask: number): boolean {
  const cells = cellsOf(mask);
  const lines = LINES.filter((line) => line.every((i) => cells[i])).length;
  return lines >= LINES_TO_WIN && cells.filter(Boolean).length <= calls && score === challengeScore(calls);
}

/**
 * Reads a challenge from a URL's search params; undefined unless every field is present
 * and the result is one the game can produce, up to tomorrow's Daily (`now`'s UTC day + 1,
 * so a viewer's clock skew never hides a fresh link). Undefined means a plain Daily invite.
 */
export function parseChallenge(
  params: { get(name: string): string | null },
  now: Date = new Date(),
): DailyChallenge | undefined {
  const nickname = cleanName(params.get("vs"));
  const number = int(params.get("d"), 1, challengeNumber(now.toISOString().slice(0, 10)) + 1);
  const score = int(params.get("s"), 0, 100_000);
  const calls = int(params.get("c"), 1, 25);
  const mask = int(params.get("m"), 0, FULL_MASK);
  if (!nickname || number === undefined || score === undefined || calls === undefined || mask === undefined) {
    return undefined;
  }
  return possible(score, calls, mask) ? { nickname, number, score, calls, mask } : undefined;
}

/**
 * How a result stands against the challenge: the higher score wins, fewer calls breaks a tie.
 * The viewer's own link (their name, their exact result) is "own", not a dead heat with themselves.
 */
export function versus(
  mine: { score: number; callsToBingo: number; nickname?: string; mask?: number },
  theirs: DailyChallenge,
): "won" | "lost" | "tied" | "own" {
  if (mine.score !== theirs.score) return mine.score > theirs.score ? "won" : "lost";
  if (mine.callsToBingo !== theirs.calls) return mine.callsToBingo < theirs.calls ? "won" : "lost";
  const sameName =
    mine.nickname !== undefined && cleanName(mine.nickname, true).toLowerCase() === theirs.nickname.toLowerCase();
  return sameName && mine.mask === theirs.mask ? "own" : "tied";
}
