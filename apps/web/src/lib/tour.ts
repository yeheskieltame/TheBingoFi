/**
 * The new-player guide: a page-by-page tour of the launcher, then a coached
 * first match against Bot Lv1. Pure data and rules only - components/tour/
 * renders them (this app has no DOM test harness, see web/README.md).
 *
 * A step's `target` is the `data-tour` value of the element it points at;
 * without one the guide talks from the middle of the screen.
 */

export type TourStepId =
  | "welcome"
  | "learnDemo"
  | "learnLines"
  | "learnSkills"
  | "home"
  | "play"
  | "quests"
  | "market"
  | "clubhouse"
  | "profile"
  | "ready";

export interface TourStep {
  readonly id: TourStepId;
  readonly path: string;
  readonly target?: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  { id: "welcome", path: "/learn" },
  { id: "learnDemo", path: "/learn", target: "learn-demo" },
  { id: "learnLines", path: "/learn", target: "learn-lines" },
  { id: "learnSkills", path: "/learn", target: "learn-skills" },
  { id: "home", path: "/", target: "nav-home" },
  { id: "play", path: "/play", target: "play-modes" },
  { id: "quests", path: "/quests", target: "nav-quests" },
  { id: "market", path: "/market", target: "nav-market" },
  { id: "clubhouse", path: "/clubhouse", target: "nav-clubhouse" },
  { id: "profile", path: "/", target: "player-chip" },
  { id: "ready", path: "/play", target: "nickname" },
];

/** Where the first coached match starts: VS Bot Lv1, no skills, coach on. */
export const TUTORIAL_MATCH_HREF = "/play/match?bot=1&tutorial=1";

export const TOUR_STORAGE_KEY = "thebingofi:tour";
/** Fired on window when the stored tour state changes in this tab (lib/tour's `saveTourState`). */
export const TOUR_EVENT = "thebingofi:tour";

/** "done" also covers a skipped tour and a player who already knew the game. */
export type TourState = { readonly status: "active"; readonly step: number } | { readonly status: "done" };

export function parseTourState(raw: string | null): TourState | null {
  if (raw === "done") return { status: "done" };
  const step = raw !== null && /^\d+$/.test(raw) ? Number(raw) : -1;
  return step >= 0 && step < TOUR_STEPS.length ? { status: "active", step } : null;
}

export function serializeTourState(state: TourState): string {
  return state.status === "done" ? "done" : String(state.step);
}

/**
 * Whether a first visit should be sent into the tour: no tour state yet, a
 * player who has never finished a match, and not a visitor who came through
 * a link to something specific (a shared profile, a friend's room invite).
 * `matchesPlayed` is undefined while progression is still loading.
 */
export function shouldAutoStart(
  state: TourState | null,
  matchesPlayed: number | undefined,
  pathname: string,
  search: string,
): boolean {
  if (state !== null || matchesPlayed !== 0) return false;
  if (pathname.startsWith("/profile/")) return false;
  return !new URLSearchParams(search).has("invite");
}

// -- the coached first match ------------------------------------------------

export type CoachTipId = "draft" | "lock" | "firstCall" | "botTurn" | "strategy" | "line" | "won" | "lost";

export interface CoachInput {
  readonly phase: "draft" | "playing" | "finished" | "other";
  readonly boardLocked: boolean;
  /** Null while the match view has not arrived yet (the phase flips to "playing" first). */
  readonly myTurn: boolean | null;
  readonly lineCount: number;
  readonly won: boolean;
}

/** Tips that stay up until the player taps "Got it" - the bot's turn is over in a second, too fast to read otherwise. */
const STICKY: ReadonlySet<CoachTipId> = new Set(["botTurn", "strategy", "line"]);

/**
 * The tip for this moment of the tutorial match, or null for none. `current`
 * is the tip on screen now. A tip that stops applying (the player called, the
 * board got locked) is marked seen by the caller, so the sequence advances on
 * its own as the player plays.
 */
export function coachTip(
  input: CoachInput,
  seen: ReadonlySet<CoachTipId>,
  current: CoachTipId | null = null,
): CoachTipId | null {
  const fresh = (id: CoachTipId) => (seen.has(id) ? null : id);
  if (input.phase === "finished") return input.won ? "won" : "lost";
  if (input.phase === "draft") return input.boardLocked ? null : (fresh("draft") ?? "lock");
  if (input.phase !== "playing" || input.myTurn === null) return null;
  // The player's first turn is the one tip that must not wait behind a sticky one:
  // the bot's turn is over by then, and the board is waiting for a call.
  if (input.myTurn && !seen.has("firstCall")) return "firstCall";
  if (current && STICKY.has(current) && !seen.has(current)) return current;
  if (input.lineCount >= 1 && !seen.has("line")) return "line";
  if (input.myTurn) return fresh("firstCall") ?? fresh("strategy");
  return fresh("botTurn");
}

/** The element of `[data-tour=target]` that is actually on screen (the player chip exists twice, one per breakpoint). */
export function visibleTarget(target: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)) {
    if (el.getClientRects().length > 0) return el;
  }
  return null;
}
