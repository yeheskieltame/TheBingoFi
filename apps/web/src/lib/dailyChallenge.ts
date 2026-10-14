/**
 * "Beat my Daily" links. Everyone plays the same call sequence each day, so a
 * friend can face exactly the result you got: the link carries your name,
 * the day's number, your score, your calls to BINGO and which cells you had
 * marked (a 25-bit mask - positions only, never numbers, so it spoils
 * nothing). Plain query params, no server round-trip.
 * // ponytail: the link is unsigned; it only ever powers a bragging banner, never points or rewards.
 */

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

/** Reads a challenge from a URL's search params; undefined unless every field is present and sane. */
export function parseChallenge(params: { get(name: string): string | null }): DailyChallenge | undefined {
  const nickname = params.get("vs")?.trim().slice(0, 24);
  const number = int(params.get("d"), 1, 1_000_000);
  const score = int(params.get("s"), 0, 100_000);
  const calls = int(params.get("c"), 1, 25);
  const mask = int(params.get("m"), 0, FULL_MASK);
  if (!nickname || number === undefined || score === undefined || calls === undefined || mask === undefined) {
    return undefined;
  }
  return { nickname, number, score, calls, mask };
}

/** How a result stands against the challenge: the higher score wins, fewer calls breaks a tie. */
export function versus(mine: { score: number; callsToBingo: number }, theirs: DailyChallenge): "won" | "lost" | "tied" {
  if (mine.score !== theirs.score) return mine.score > theirs.score ? "won" : "lost";
  if (mine.callsToBingo !== theirs.calls) return mine.callsToBingo < theirs.calls ? "won" : "lost";
  return "tied";
}
