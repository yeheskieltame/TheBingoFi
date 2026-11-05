/**
 * The Clubhouse activity feed: cards the server writes on its own when
 * something happens in play (realtime/server.ts and api/http.ts call `add`),
 * and the stamps players put on them. Cards carry the nickname the player
 * used and, on read, their linked wallet - never the account id.
 *
 * Two backends behind one interface, like plaza/plaza.ts.
 * // ponytail: in-memory backend resets on restart and keeps the newest FEED_KEEP cards; only Postgres persists.
 */
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

import { STAMPS, type ActivityData, type ActivityEvent, type FeedReactAckData, type Stamp } from "@thebingofi/protocol";

import { pool as defaultPool } from "../db/pool.ts";
import { serverError } from "../errors.ts";
import type { ClubFeedScope } from "./clubStore.ts";
import { authorKey } from "./authorKey.ts";

/** Cards per feed:history page. */
export const FEED_PAGE = 30;
const FEED_KEEP = 500;
/**
 * A club feed only looks this far back, so a quiet club's page never scans
 * the whole feed history for cards that aren't there.
 */
export const CLUB_FEED_WINDOW_MS = 30 * 24 * 60 * 60_000;

export interface ActivityInput {
  readonly accountId: string;
  readonly nickname: string;
  /** Only the in-memory backend uses it; Postgres joins the current wallet on read. */
  readonly wallet?: string;
  readonly data: ActivityData;
}

export interface ActivityStore {
  add(input: ActivityInput, now?: number): Promise<ActivityEvent>;
  /**
   * Newest first, FEED_PAGE at most, older than `before` when given, only
   * `authors`' cards when given; `mine` is the viewer's stamps. `beforeId`
   * (the last card of the previous page) breaks ties, so cards written in the
   * same millisecond as a page's last card aren't skipped.
   */
  list(
    viewerId: string | undefined,
    before?: number,
    authors?: readonly string[],
    beforeId?: string,
  ): Promise<ActivityEvent[]>;
  /**
   * A club's own feed, newest first, FEED_PAGE at most: its club cards (club_joined/club_goal with its
   * tag since it was founded) and its current members' other cards since they joined, within CLUB_FEED_WINDOW_MS.
   */
  clubFeed(viewerId: string | undefined, scope: ClubFeedScope, now?: number): Promise<ActivityEvent[]>;
  /** Toggles `stamp` for `accountId`; undefined when the card doesn't exist. */
  react(eventId: string, accountId: string, stamp: Stamp): Promise<FeedReactAckData | undefined>;
  /** Called with every new card - realtime/server.ts broadcasts it as feed:event. */
  subscribe(listener: (event: ActivityEvent) => void): () => void;
}

export function isStamp(value: unknown): value is Stamp {
  return typeof value === "string" && (STAMPS as readonly string[]).includes(value);
}

/** The furthest a JS Date reaches either side of 1970; past it `new Date(ms)` is Invalid Date. */
const MAX_DATE_MS = 8.64e15;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * feed:history's paging cursor: nothing (page 1), or a real `before` time and
 * optionally the `beforeId` card. No card predates 1970, so an older time is
 * clamped to it and reads as an empty page: Postgres timestamptz stops at
 * 4713 BC, well inside the JS Date range, and used to answer INTERNAL.
 */
export function parseFeedCursor(payload: unknown): { before?: number; beforeId?: string } {
  const { before: raw, beforeId } = (payload ?? {}) as { before?: unknown; beforeId?: unknown };
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "number" || !(Math.abs(raw) <= MAX_DATE_MS)) {
    throw serverError("INVALID_PAYLOAD", "before must be a time in epoch ms");
  }
  const before = Math.max(raw, 0);
  if (beforeId === undefined || beforeId === null) return { before };
  if (typeof beforeId !== "string" || !UUID_RE.test(beforeId)) {
    throw serverError("INVALID_PAYLOAD", "beforeId must be a card id");
  }
  return { before, beforeId: beforeId.toLowerCase() };
}

interface StoredEvent {
  readonly id: string;
  readonly accountId: string;
  readonly nickname: string;
  readonly wallet?: string;
  readonly data: ActivityData;
  readonly at: number;
  /** stamp -> accounts that used it */
  readonly stamps: Map<Stamp, Set<string>>;
}

function countsOf(stamps: ReadonlyMap<Stamp, ReadonlySet<string>>): Partial<Record<Stamp, number>> {
  const counts: Partial<Record<Stamp, number>> = {};
  for (const [stamp, who] of stamps) if (who.size > 0) counts[stamp] = who.size;
  return counts;
}

function mineOf(stamps: ReadonlyMap<Stamp, ReadonlySet<string>>, viewerId: string | undefined): Stamp[] {
  return viewerId ? STAMPS.filter((stamp) => stamps.get(stamp)?.has(viewerId)) : [];
}

/** Whether a card belongs in a club's feed (see ActivityStore.clubFeed); Postgres runs the same rule in SQL. */
function inClubFeed(scope: ClubFeedScope, accountId: string, at: number, data: ActivityData): boolean {
  if (data.kind === "club_joined" || data.kind === "club_goal") return data.tag === scope.tag && at >= scope.since;
  const member = scope.members.find((m) => m.accountId === accountId);
  return member !== undefined && at >= member.joinedAt;
}

function createInMemoryActivityStore(notify: (event: ActivityEvent) => void): Omit<ActivityStore, "subscribe"> {
  const events: StoredEvent[] = [];

  const view = (e: StoredEvent, viewerId: string | undefined): ActivityEvent => ({
    id: e.id,
    nickname: e.nickname,
    ...(e.wallet ? { wallet: e.wallet } : {}),
    author: authorKey(e.accountId),
    at: e.at,
    data: e.data,
    reactions: countsOf(e.stamps),
    mine: mineOf(e.stamps, viewerId),
  });

  return {
    async add(input, now = Date.now()) {
      const stored: StoredEvent = { id: randomUUID(), ...input, at: now, stamps: new Map() };
      events.push(stored);
      if (events.length > FEED_KEEP) events.shift();
      const event = view(stored, undefined);
      notify(event);
      return event;
    },
    async list(viewerId, before, authors, beforeId) {
      const cut = beforeId === undefined ? -1 : events.findIndex((e) => e.id === beforeId);
      return (cut >= 0 ? events.slice(0, cut) : events)
        .filter(
          (e) => (before === undefined || cut >= 0 || e.at < before) && (!authors || authors.includes(e.accountId)),
        )
        .slice(-FEED_PAGE)
        .reverse()
        .map((e) => view(e, viewerId));
    },
    async clubFeed(viewerId, scope, now = Date.now()) {
      const floor = Math.max(scope.since, now - CLUB_FEED_WINDOW_MS);
      return events
        .filter((e) => e.at >= floor && inClubFeed(scope, e.accountId, e.at, e.data))
        .slice(-FEED_PAGE)
        .reverse()
        .map((e) => view(e, viewerId));
    },
    async react(rawId, accountId, stamp) {
      const eventId = rawId.toLowerCase();
      const e = events.find((candidate) => candidate.id === eventId);
      if (!e) return undefined;
      const who = e.stamps.get(stamp) ?? new Set<string>();
      if (who.has(accountId)) who.delete(accountId);
      else who.add(accountId);
      e.stamps.set(stamp, who);
      return { eventId, reactions: countsOf(e.stamps), mine: mineOf(e.stamps, accountId) };
    },
  };
}

interface EventRow {
  readonly id: string;
  readonly nickname: string;
  readonly wallet: string | null;
  readonly account_id: string;
  readonly data: ActivityData;
  readonly created_at: Date;
  readonly reactions: Partial<Record<Stamp, number>>;
  readonly mine: Stamp[];
}

const SELECT_EVENTS = `
  SELECT e.id, e.nickname, p.wallet, e.account_id, e.data, e.created_at,
         COALESCE((SELECT jsonb_object_agg(stamp, n) FROM (
           SELECT stamp, count(*)::int AS n FROM activity_reactions WHERE event_id = e.id GROUP BY stamp) s), '{}') AS reactions,
         COALESCE((SELECT array_agg(stamp) FROM activity_reactions WHERE event_id = e.id AND account_id = $1), '{}') AS mine
  FROM activity_events e JOIN players p ON p.id = e.account_id`;

function rowToEvent(row: EventRow): ActivityEvent {
  return {
    id: row.id,
    nickname: row.nickname,
    ...(row.wallet ? { wallet: row.wallet } : {}),
    author: authorKey(row.account_id),
    at: row.created_at.getTime(),
    data: row.data,
    reactions: row.reactions,
    mine: STAMPS.filter((stamp) => row.mine.includes(stamp)),
  };
}

function createPostgresActivityStore(
  pg: Pool,
  notify: (event: ActivityEvent) => void,
): Omit<ActivityStore, "subscribe"> {
  async function reactions(eventId: string, accountId: string): Promise<FeedReactAckData> {
    const { rows } = await pg.query<{ stamp: Stamp; n: number; mine: boolean }>(
      `SELECT stamp, count(*)::int AS n, bool_or(account_id = $2) AS mine
       FROM activity_reactions WHERE event_id = $1 GROUP BY stamp`,
      [eventId, accountId],
    );
    const counts: Partial<Record<Stamp, number>> = {};
    for (const row of rows) counts[row.stamp] = row.n;
    return { eventId, reactions: counts, mine: STAMPS.filter((s) => rows.some((r) => r.stamp === s && r.mine)) };
  }

  return {
    async add(input, now = Date.now()) {
      const id = randomUUID();
      await pg.query(
        `INSERT INTO activity_events (id, account_id, nickname, data, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [id, input.accountId, input.nickname, input.data, new Date(now)],
      );
      const { rows } = await pg.query<EventRow>(`${SELECT_EVENTS} WHERE e.id = $2`, [null, id]);
      const event = rowToEvent(rows[0]!);
      notify(event);
      return event;
    },
    async list(viewerId, before, authors, beforeId) {
      // Keyset on (created_at, id): cards that share the boundary card's millisecond come on the next page.
      const { rows } = await pg.query<EventRow>(
        `${SELECT_EVENTS}
         WHERE ($2::timestamptz IS NULL OR e.created_at < $2 OR (e.created_at = $2 AND e.id < $5::uuid))
           AND ($4::uuid[] IS NULL OR e.account_id = ANY($4))
         ORDER BY e.created_at DESC, e.id DESC LIMIT $3`,
        [
          viewerId ?? null,
          before === undefined ? null : new Date(before),
          FEED_PAGE,
          authors ?? null,
          beforeId ?? null,
        ],
      );
      return rows.map(rowToEvent);
    },
    async clubFeed(viewerId, scope, now = Date.now()) {
      // $7 bounds the created_at index scan; every card the club shows is newer than its founding anyway.
      const { rows } = await pg.query<EventRow>(
        `${SELECT_EVENTS}
         LEFT JOIN unnest($3::uuid[], $4::timestamptz[]) AS m(account_id, joined_at) ON m.account_id = e.account_id
         WHERE e.created_at >= $7
           AND CASE WHEN e.data->>'kind' IN ('club_joined', 'club_goal')
                    THEN e.data->>'tag' = $5 AND e.created_at >= $6
                    ELSE e.created_at >= m.joined_at END
         ORDER BY e.created_at DESC LIMIT $2`,
        [
          viewerId ?? null,
          FEED_PAGE,
          scope.members.map((m) => m.accountId),
          scope.members.map((m) => new Date(m.joinedAt)),
          scope.tag,
          new Date(scope.since),
          new Date(Math.max(scope.since, now - CLUB_FEED_WINDOW_MS)),
        ],
      );
      return rows.map(rowToEvent);
    },
    async react(rawId, accountId, stamp) {
      const eventId = rawId.toLowerCase();
      if (!UUID_RE.test(eventId)) return undefined; // a malformed id can't be a card
      const client = await pg.connect();
      try {
        await client.query("BEGIN");
        // Locking the card runs a double-tap's two toggles one after the other (off -> on -> off).
        const exists = await client.query(`SELECT 1 FROM activity_events WHERE id = $1 FOR NO KEY UPDATE`, [eventId]);
        if (exists.rowCount === 0) {
          await client.query("ROLLBACK");
          return undefined;
        }
        const removed = await client.query(
          `DELETE FROM activity_reactions WHERE event_id = $1 AND account_id = $2 AND stamp = $3`,
          [eventId, accountId, stamp],
        );
        if (removed.rowCount === 0) {
          await client.query(
            `INSERT INTO activity_reactions (event_id, account_id, stamp) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [eventId, accountId, stamp],
          );
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
      return reactions(eventId, accountId);
    },
  };
}

/** Postgres when `pg` (default: db/pool.ts's pool) is set, else in-memory. */
export function createActivityStore(pg: Pool | null | undefined = defaultPool): ActivityStore {
  const listeners = new Set<(event: ActivityEvent) => void>();
  const notify = (event: ActivityEvent) => {
    for (const listener of listeners) listener(event);
  };
  const backend = pg ? createPostgresActivityStore(pg, notify) : createInMemoryActivityStore(notify);
  return {
    ...backend,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
