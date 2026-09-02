import { diffJuice, type JuiceEvent, type JuiceInputs } from "./juice.ts";
import type { SfxName } from "./sfx.ts";

/**
 * The bookkeeping between lib/juice.ts (pure diff) and hooks/useJuice.ts (the
 * subscription): identity for each event, a bounded queue of the ones that
 * still owe the player an animation, and the event -> sound mapping.
 *
 * Pure and DOM-free on purpose - "did this event already fire?" is the one
 * thing an effect running twice (React StrictMode) must never get wrong, so
 * the rule lives here where a test can pin it instead of inside a hook
 * (`advanceJuice` below IS that rule - useJuice.ts is a thin ref-read /
 * call / ref-write wrapper over it, per Task 2 review round 1, I2).
 */

/** A juice event plus the identity every consumer de-duplicates on. */
export interface IdentifiedJuiceEvent {
  readonly id: number;
  readonly event: JuiceEvent;
}

/**
 * How many un-consumed events the queue keeps. `appendEvents` below only
 * lets RENDERED_KINDS events in, so the cap bounds live, actually-animating
 * moments - not every kind the diff can produce - and eviction (oldest
 * first) is a true last resort rather than the queue's normal steady state.
 */
export const JUICE_QUEUE_LIMIT = 32;

/**
 * The only kinds a juice component renders today (`CallStamp`,
 * `MatchBoard`'s daub, `LineSweep`, `SkillCastCard` - see MatchBoard.tsx's
 * `eventsOfKind` calls, kept beside this list on purpose). `appendEvents`
 * drops everything else before it ever reaches the queue: `turn_changed`
 * alone fires roughly once per call, and with no consumer to retire it, it
 * would otherwise sit in the queue until eviction made room - the effective
 * headroom for a kind that DOES render becomes "however many un-rendered
 * events arrived since", not the full 32 slots (I3).
 *
 * A kind is only ever added here in the SAME change that gives it a consumer
 * to retire it: `skill_pending`/`skill_resolved` came with Task 3's
 * `SkillCastCard`, and `match_won` with Task 4's `MatchResult` win sequence.
 * `phase_changed` and `turn_changed` are still driven straight off the view
 * (a value read from the view is correct on the first frame and after a
 * reconnect), so they stay out.
 */
const RENDERED_KINDS: ReadonlySet<JuiceEvent["kind"]> = new Set([
  "number_called",
  "cells_marked",
  "lines_completed",
  "skill_pending",
  "skill_resolved",
  "match_won",
]);

/**
 * The kinds whose ONLY consumer is the board (MatchBoard's daub, CallStamp,
 * LineSweep, SkillCastCard). When the playing phase ends, that component
 * unmounts and nothing is left to retire them - so they are dropped at the
 * phase boundary instead of lingering until eviction and then animating on a
 * board that belongs to the NEXT match ("Play Again" reuses this hook
 * instance). See `advanceJuice`.
 *
 * `match_won` is deliberately NOT in this set - it is produced in the same
 * batch as the phase change TO `finished`, and its consumer (the result card)
 * is the thing that phase change mounts. It gets the mirrored treatment
 * below instead: FINISHED_ONLY_KINDS/`leavesFinishedPhase`.
 */
const IN_MATCH_KINDS: ReadonlySet<JuiceEvent["kind"]> = new Set([
  "number_called",
  "cells_marked",
  "lines_completed",
  "skill_pending",
  "skill_resolved",
]);

/**
 * True when this batch takes the board off the screen: any phase change to
 * something other than `playing`. Entering `playing` is deliberately not a
 * boundary - the board is about to mount, and in-match events arriving in
 * that same batch have a consumer waiting for them.
 */
export function leavesPlayingPhase(events: readonly JuiceEvent[]): boolean {
  return events.some((event) => event.kind === "phase_changed" && event.to !== "playing");
}

/**
 * Drops every in-match kind. Returns the SAME array when nothing matched, so
 * a phase change with an already-empty board queue causes no state update.
 */
export function dropInMatchEvents(queue: readonly IdentifiedJuiceEvent[]): readonly IdentifiedJuiceEvent[] {
  const next = queue.filter((entry) => !IN_MATCH_KINDS.has(entry.event.kind));
  return next.length === queue.length ? queue : next;
}

/**
 * The kinds whose ONLY consumer is the result card (MatchResult), which
 * exists only in the `finished` phase - today just `match_won`. The mirror of
 * IN_MATCH_KINDS, added for Task 4 review round 1's C1: without this, an
 * unconsumed `match_won` rides straight into the next match.
 *
 * The leak was real, not exotic: MatchResult's card only consumes its
 * `match_won` at the END of the celebration sequence
 * (WIN_SEQUENCE_TOTAL_MS ~= 1.77s), but "Play Again" is on the card from its
 * first frame and takes the phase out of `finished` well before that -
 * `leaveRoom` -> `dispatch({type:"reset"})` (hooks/useRoom.ts) drops the room
 * phase to `null` immediately. The effect's cleanup only clears its own
 * timers; nothing else was ever responsible for retiring the event, and
 * `dropInMatchEvents` deliberately preserves `match_won` (see above). The
 * next match's `match_won` would then queue BEHIND the stale one, and the
 * result card - reading `eventsOfKind(events, "match_won")[0]` - would arm on
 * the stale id, replay the whole sequence a second time, and only THEN see
 * the real one and re-arm again.
 */
const FINISHED_ONLY_KINDS: ReadonlySet<JuiceEvent["kind"]> = new Set(["match_won"]);

/**
 * True when this batch takes the result card off the screen: any phase
 * change to something other than `finished`. The exact mirror of
 * `leavesPlayingPhase` - same asymmetric `to`-only check (not `from ===
 * "finished"`): a `reset` can carry `phase: null` (no "before" to compare
 * against `to`), so keying on the destination alone is what still catches
 * `finished -> null -> <next phase>` correctly.
 */
export function leavesFinishedPhase(events: readonly JuiceEvent[]): boolean {
  return events.some((event) => event.kind === "phase_changed" && event.to !== "finished");
}

/**
 * Drops every finished-only kind. Returns the SAME array when nothing
 * matched, mirroring `dropInMatchEvents`.
 */
export function dropFinishedEvents(queue: readonly IdentifiedJuiceEvent[]): readonly IdentifiedJuiceEvent[] {
  const next = queue.filter((entry) => !FINISHED_ONLY_KINDS.has(entry.event.kind));
  return next.length === queue.length ? queue : next;
}

/** The first id `withEventIds` hands out; 0 stays free as "no event". */
export const FIRST_JUICE_EVENT_ID = 1;

/**
 * Labels a batch of events with consecutive ids starting at `nextId`, and
 * returns the id the NEXT batch must start from. Ids are monotonic for the
 * lifetime of the hook and never reused, so "have I shown this one?" is a
 * number comparison rather than a guess based on array position or content
 * (two identical `cells_marked` events are two different moments).
 */
export function withEventIds(
  events: readonly JuiceEvent[],
  nextId: number,
): { readonly entries: readonly IdentifiedJuiceEvent[]; readonly nextId: number } {
  const entries = events.map((event, offset) => ({ id: nextId + offset, event }));
  return { entries, nextId: nextId + events.length };
}

/**
 * Filters `entries` down to RENDERED_KINDS (I3), appends the survivors, and
 * trims the oldest overflow (see JUICE_QUEUE_LIMIT). Returns the same array
 * when nothing survives the filter - a batch that is entirely
 * `turn_changed`, say, causes no state update at all.
 *
 * Sounds are unaffected: `soundsFor` fans out from the diff's raw output in
 * useJuice.ts, never from this queue, so a filtered-out kind can still play
 * its sound; only the animation-facing queue is kind-restricted.
 */
export function appendEvents(
  queue: readonly IdentifiedJuiceEvent[],
  entries: readonly IdentifiedJuiceEvent[],
  limit: number = JUICE_QUEUE_LIMIT,
): readonly IdentifiedJuiceEvent[] {
  const rendered = entries.filter((entry) => RENDERED_KINDS.has(entry.event.kind));
  if (rendered.length === 0) return queue;
  const next = [...queue, ...rendered];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/**
 * Drops one event by id. Returns the SAME array reference when the id is not
 * in the queue, so a component that reports "done" twice (an `animationend`
 * plus its reduced-motion fallback timer) causes no second state update and
 * no second render.
 */
export function consumeEvent(queue: readonly IdentifiedJuiceEvent[], id: number): readonly IdentifiedJuiceEvent[] {
  const next = queue.filter((entry) => entry.id !== id);
  return next.length === queue.length ? queue : next;
}

/** Every entry of `kind`, oldest first - the shape each juice component renders from. */
export function eventsOfKind<K extends JuiceEvent["kind"]>(
  queue: readonly IdentifiedJuiceEvent[],
  kind: K,
): readonly { readonly id: number; readonly event: Extract<JuiceEvent, { kind: K }> }[] {
  return queue.filter(
    (entry): entry is { id: number; event: Extract<JuiceEvent, { kind: K }> } => entry.event.kind === kind,
  );
}

/**
 * Which sounds one event plays (lib/sfx.ts's palette), in order.
 *
 * The Phase 8 plan's mapping, and why each one is keyed where it is:
 *  - `call` on every `number_called`: a number being announced to the room is
 *    audible whoever called it - the tick is the room's metronome, not "my"
 *    feedback.
 *  - `daub` on `cells_marked`: that event only ever lists cells on MY board,
 *    so the thock is by construction the sound of my own board changing. One
 *    thock per event, not per cell - a Double Call that marks two cells is one
 *    moment, and five overlapping thumps would just be noise.
 *  - `letter` only when `lines_completed` actually moves the count (`to >
 *    from`): a Cell Swap can complete one line while breaking another, and
 *    that snapshot gets its sweep but no chime, because no BINGO letter lit
 *    up. The chime must agree with what the player can see.
 *  - `daub` again on MY OWN `skill_pending`: the card leaving my hand and
 *    landing on the board is a physical thock, and it is deliberately the
 *    same voice the board's own marks use rather than a new synth (the plan
 *    caps the palette at six sounds). An OPPONENT's pending skill is silent -
 *    the amber banner already pulses for it, and a sound I cannot act on is
 *    noise.
 *  - `clash` only on a `skill_resolved` whose `nullified` is true. That flag
 *    is the server's own `skill:resolved` payload (lib/juice.ts feeds
 *    useRoom's `skillResolutions` into the diff), never a guess derived from
 *    the view - a skill that simply resolved has no clash to play.
 *  - `win` or `lose` on `match_won`, chosen by `isMe`. It is HERE and not in
 *    MatchResult on purpose: this table is the single place a sound is
 *    chosen, which is what makes "exactly once" a property of `advanceJuice`
 *    (tested) rather than of a component's render count. The note therefore
 *    fires the moment the winning view lands - about one phase cross-fade
 *    (175ms) before the result card is on screen, so the sound leads the
 *    sequence it belongs to.
 */
export function soundsFor(event: JuiceEvent): readonly SfxName[] {
  switch (event.kind) {
    case "number_called":
      return ["call"];
    case "cells_marked":
      return ["daub"];
    case "lines_completed":
      return event.to > event.from ? ["letter"] : [];
    case "skill_pending":
      return event.byMe ? ["daub"] : [];
    case "skill_resolved":
      return event.nullified ? ["clash"] : [];
    case "match_won":
      return [event.isMe ? "win" : "lose"];
    default:
      return [];
  }
}

/**
 * Everything `advanceJuice` carries forward between snapshots: the previous
 * inputs (for the next diff), the next free event id, and the animation
 * queue itself. Owned entirely by useJuice.ts, one field per `useRef`/
 * `useState` the hook used to manage by hand.
 */
export interface JuiceQueueState {
  readonly previous: JuiceInputs | null;
  readonly nextId: number;
  readonly queue: readonly IdentifiedJuiceEvent[];
}

/** The state before the first snapshot has ever landed. */
export const INITIAL_JUICE_QUEUE_STATE: JuiceQueueState = {
  previous: null,
  nextId: FIRST_JUICE_EVENT_ID,
  queue: [],
};

export interface AdvanceJuiceResult {
  readonly state: JuiceQueueState;
  /**
   * The events THIS call actually produced, oldest first - `[]` when `next`
   * is identical (by `diffJuice`'s content-based comparison) to
   * `state.previous`, which is exactly what makes this once-only under React
   * StrictMode's double-invoke: the second call in `previous -> [effect A,
   * effect B, cleanup A, effect A, effect B]` diffs `next` against a
   * `state.previous` the first call already set to that same `next`, so it
   * is a no-op. useJuice.ts fans sound out from `fresh`, never from
   * `state.queue` (see `soundsFor`'s doc comment) - a kind `appendEvents`
   * filters out of the queue must still sound exactly once.
   */
  readonly fresh: readonly JuiceEvent[];
}

/**
 * The pure step at the heart of useJuice.ts (Task 2 review round 1, I2):
 * diff one new snapshot against the carried-forward state, and return the
 * next state plus what was freshly produced. Everything the hook used to do
 * with a ref shuffle - "diff, stamp ids, append, remember" - is one call to
 * this function, so the once-only contract can be pinned by a test instead
 * of only argued from React semantics.
 *
 * Three invariants a caller can rely on, all exercised by juiceQueue.test.ts:
 *  - Calling this twice with the SAME `next` (StrictMode's simulated
 *    remount) returns `fresh: []` the second time, and a `state` whose
 *    `queue` is the identical reference (nothing to append).
 *  - A re-render between "diff produced events" and "the events were
 *    consumed" cannot lose or duplicate anything: `state` is the only
 *    carrier of what happened, there is no side channel.
 *  - An unmount/remount (a fresh `INITIAL_JUICE_QUEUE_STATE`) treats the
 *    next snapshot as a first sighting - the same rule `diffJuice(null, next)`
 *    already applies to a genuine first mount or a mid-match join.
 *  - Leaving the playing phase retires every in-match kind, queued OR
 *    arriving in that same batch (see IN_MATCH_KINDS). Sounds are unaffected:
 *    `fresh` is the diff's raw output, so the winning call still ticks, its
 *    cells still thock and the fifth line still chimes - only the animations
 *    nobody is left to draw are dropped.
 *  - Leaving the `finished` phase retires `match_won` the same way (see
 *    FINISHED_ONLY_KINDS/`leavesFinishedPhase`, Task 4 review round 1, C1):
 *    "Play Again" inside the celebration window can no longer leave a stale
 *    `match_won` in the queue for the NEXT match's win to queue up behind.
 */
export function advanceJuice(state: JuiceQueueState, next: JuiceInputs): AdvanceJuiceResult {
  const produced = diffJuice(state.previous, next);
  if (produced.length === 0) {
    return { state: { ...state, previous: next }, fresh: [] };
  }

  const { entries, nextId } = withEventIds(produced, state.nextId);
  const boardLeaving = leavesPlayingPhase(produced);
  const finishedLeaving = leavesFinishedPhase(produced);

  const dropStale = (queue: readonly IdentifiedJuiceEvent[]) => {
    const afterBoard = boardLeaving ? dropInMatchEvents(queue) : queue;
    return finishedLeaving ? dropFinishedEvents(afterBoard) : afterBoard;
  };

  const carried = dropStale(state.queue);
  const admitted = dropStale(entries);
  const queue = appendEvents(carried, admitted);
  return { state: { previous: next, nextId, queue }, fresh: produced };
}
