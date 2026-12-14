/** The Clubhouse: Plaza chat, referrals, clubs and the activity feed. */

import type {
  ClubCreatePayload,
  ClubGetAckData,
  ClubGetPayload,
  ClubJoinPayload,
  ClubListAckData,
  EmptyAckData,
  FeedHistoryAckData,
  FeedHistoryPayload,
  FeedReactAckData,
  FeedReactPayload,
  PlazaHistoryAckData,
  PlazaReportAckData,
  PlazaReportPayload,
  PlazaSendAckData,
  PlazaSendPayload,
  ReferralClaimAckData,
  ReferralClaimPayload,
} from "@thebingofi/protocol";
import { periodKeyFor } from "@thebingofi/engine/quest";
import { getProgression } from "../../api/progressionStore.ts";
import { serverError } from "../../errors.ts";
import { isStamp, parseFeedCursor } from "../../social/activityStore.ts";
import { createClubCardThrottle, validateClubName, validateClubTag } from "../../social/clubStore.ts";
import { validateNickname } from "../../social/nickname.ts";
import { sharesLastMatch } from "../matchEnd.ts";
import { emitQuestEventWithCards, today } from "../progress.ts";
import { CLUBHOUSE_CHANNEL, ensureAccountId, safeHandler } from "../sockets.ts";
import type { RealtimeContext, RealtimeSocket } from "../types.ts";

export function socialHandlers(ctx: RealtimeContext): (socket: RealtimeSocket) => void {
  const { io, identity, plaza, activity, clubs, verifyLoadout, plazaMinMatches, seatNames } = ctx;
  const { established, assertNotBanned, claimReferral } = ctx;
  const clubCards = createClubCardThrottle();

  /** The spam/abuse gate for free text, stamps and clubs: the account must have finished plazaMinMatches matches. */
  async function assertPlayed(accountId: string | undefined): Promise<void> {
    if (plazaMinMatches <= 0) return;
    const played = accountId ? (await getProgression(accountId)).matchesPlayed : 0;
    if (played < plazaMinMatches) throw serverError("PLAY_FIRST", `Finish ${plazaMinMatches} match first`);
  }

  /** The account's own name (seat name, else stored name), else the payload's; validated either way. */
  async function nameOf(accountId: string | undefined, nickname: unknown): Promise<string> {
    const known = accountId && (seatNames.get(accountId) ?? (await identity.storedNickname(accountId)));
    if (known) {
      try {
        return validateNickname(known);
      } catch {
        // A name stored before today's rules: fall back to the payload's.
      }
    }
    return validateNickname(nickname);
  }

  /** Only a linked wallet that owns a skill (catalog + a fresh ownership read) may show its card in the Plaza. */
  async function ownsSkill(wallet: string | undefined, skillId: number): Promise<boolean> {
    return !!wallet && !!verifyLoadout && (await verifyLoadout(wallet, [skillId])).valid;
  }

  /** A club with its own feed (its club cards, and its members' cards since they joined), as the viewer sees it. */
  async function clubView(clubId: string, viewerId: string | undefined): Promise<ClubGetAckData> {
    const week = periodKeyFor("weekly", today());
    const club = await clubs.detail(clubId, week, viewerId);
    const scope = club && (await clubs.feedScope(club.id));
    if (!club || !scope) throw serverError("NOT_FOUND", "No such club");
    return { club, events: await activity.clubFeed(viewerId, scope) };
  }
  return (socket) => {
    // -- plaza (global chat, see plaza/plaza.ts) -------------------------
    //
    // Deliberately NOT room-scoped: plaza:send broadcasts to every socket
    // with the Clubhouse open (CLUBHOUSE_CHANNEL, joined by plaza:history or
    // feed:history), never io.to(roomChannel(...)) - one global chat, see
    // docs/social-growth.mdx. Validation, trimming, rate limiting, and reply
    // rules (optional `replyTo`, max depth 1) all live in plaza.ts's
    // addMessage; this handler only forwards the raw payload in and the
    // resulting message (post or reply, same shape either way) out. History
    // stays flat/chronological - grouping replies under their post is a
    // client-side concern.

    socket.on(
      "plaza:send",
      safeHandler<PlazaSendPayload, PlazaSendAckData>(async (payload, ack) => {
        // accountId is attached ONLY if this socket already has one (see
        // plaza.ts's doc) - Plaza never forces identity creation just to
        // chat (guest play stays guest play).
        const accountId = socket.data.accountId;
        if (accountId) await assertNotBanned(accountId);
        await assertPlayed(accountId);
        // The name the account plays under (nameOf), unless a back office rename pinned
        // another one (plaza.ts still validates whichever is sent, and words a bad payload name).
        const requested = accountId
          ? await nameOf(accountId, payload?.nickname).catch(() => payload?.nickname)
          : payload?.nickname;
        const nickname =
          accountId && typeof requested === "string"
            ? await identity.nicknameFor(accountId, requested, false)
            : requested;
        const wallet = socket.data.walletAddress;
        const message = await plaza.addMessage(
          socket.id,
          { ...payload, nickname },
          undefined,
          accountId,
          wallet,
          (id) => ownsSkill(wallet, id),
        );
        ack({ ok: true, message });
        io.to(CLUBHOUSE_CHANNEL).emit("plaza:message", message);
        // Only a card of the sender's own last match counts as sharing a result.
        if (accountId && message.attachment && sharesLastMatch(accountId, message.attachment)) {
          await emitQuestEventWithCards(
            io,
            { type: "result_shared", playerId: accountId },
            { nickname: message.nickname, wallet },
          ).catch((err: unknown) => console.error("[realtime] result_shared quest event failed:", err));
        }
      }),
    );

    socket.on(
      "referral:claim",
      safeHandler<ReferralClaimPayload, ReferralClaimAckData>(async (payload, ack) => {
        const accountId = socket.data.accountId;
        if (!accountId) throw serverError("INVALID_PAYLOAD", "identity:hello first");
        await assertNotBanned(accountId);
        const code = typeof payload?.code === "string" ? payload.code.trim() : "";
        if (code.length === 0 || code.length > 16) throw serverError("INVALID_PAYLOAD", "code must be 1-16 characters");
        ack({ ok: true, result: await claimReferral(accountId, code) });
      }),
    );

    socket.on(
      "plaza:history",
      safeHandler<EmptyAckData, PlazaHistoryAckData>(async (_payload, ack) => {
        // Joined before the read: a message posted meanwhile is in the history or broadcast, never lost.
        socket.join(CLUBHOUSE_CHANNEL);
        ack({ ok: true, messages: await plaza.getHistory() });
      }),
    );

    socket.on(
      "plaza:report",
      safeHandler<PlazaReportPayload, PlazaReportAckData>(async (payload, ack) => {
        // Hiding a post takes the same standing as posting one: an existing
        // account (never minted here) that finished a match.
        const accountId = socket.data.accountId;
        if (!accountId) throw serverError("PLAY_FIRST", "Finish a match first");
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        // A report from an account that isn't established is kept for the back office but hides nothing.
        const result = await plaza.report(payload?.messageId, accountId, await established(accountId));
        if (!result) throw serverError("NOT_FOUND", "No such message");
        ack({ ok: true, hidden: result.hidden });
        if (result.hidden) io.to(CLUBHOUSE_CHANNEL).emit("plaza:hidden", { messageId: result.messageId });
      }),
    );

    socket.on(
      "club:list",
      safeHandler<EmptyAckData, ClubListAckData>(async (_payload, ack) => {
        const mine = socket.data.accountId ? await clubs.clubOf(socket.data.accountId) : undefined;
        ack({ ok: true, clubs: await clubs.list(periodKeyFor("weekly", today())), ...(mine ? { mine } : {}) });
      }),
    );

    socket.on(
      "club:get",
      safeHandler<ClubGetPayload, ClubGetAckData>(async (payload, ack) => {
        if (typeof payload?.clubId !== "string") throw serverError("INVALID_PAYLOAD", "clubId is required");
        ack({ ok: true, ...(await clubView(payload.clubId, socket.data.accountId)) });
      }),
    );

    socket.on(
      "club:create",
      safeHandler<ClubCreatePayload, ClubGetAckData>(async (payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        const nickname = await identity.nicknameFor(accountId, await nameOf(accountId, payload?.nickname));
        const member = { accountId, nickname, wallet: socket.data.walletAddress };
        const name = validateClubName(payload?.name);
        const tag = validateClubTag(payload?.tag);
        const clubId = await clubs.create(member, name, tag);
        if (clubCards.shouldPost(accountId, tag)) {
          await activity.add({ ...member, data: { kind: "club_joined", club: name, tag } });
        }
        ack({ ok: true, ...(await clubView(clubId, accountId)) });
      }),
    );

    socket.on(
      "club:join",
      safeHandler<ClubJoinPayload, ClubGetAckData>(async (payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        if (typeof payload?.clubId !== "string") throw serverError("INVALID_PAYLOAD", "clubId is required");
        const nickname = await identity.nicknameFor(accountId, await nameOf(accountId, payload?.nickname));
        const member = { accountId, nickname, wallet: socket.data.walletAddress };
        const clubId = await clubs.join(member, payload.clubId);
        const view = await clubView(clubId, accountId);
        if (clubCards.shouldPost(accountId, view.club.tag)) {
          await activity.add({ ...member, data: { kind: "club_joined", club: view.club.name, tag: view.club.tag } });
        }
        ack({ ok: true, ...view });
      }),
    );

    socket.on(
      "club:leave",
      safeHandler<EmptyAckData, EmptyAckData>(async (_payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await clubs.leave(accountId);
        ack({ ok: true });
      }),
    );

    socket.on(
      "feed:history",
      safeHandler<FeedHistoryPayload, FeedHistoryAckData>(async (payload, ack) => {
        socket.join(CLUBHOUSE_CHANNEL);
        const { before, beforeId } = parseFeedCursor(payload);
        ack({ ok: true, events: await activity.list(socket.data.accountId, before, undefined, beforeId) });
      }),
    );

    socket.on(
      "feed:react",
      safeHandler<FeedReactPayload, FeedReactAckData>(async (payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        if (typeof payload?.eventId !== "string" || !isStamp(payload?.stamp)) {
          throw serverError("INVALID_PAYLOAD", "eventId and a known stamp are required");
        }
        const result = await activity.react(payload.eventId, accountId, payload.stamp);
        if (!result) throw serverError("NOT_FOUND", "No such card");
        ack({ ok: true, ...result });
        io.to(CLUBHOUSE_CHANNEL).emit("feed:reaction", { eventId: result.eventId, reactions: result.reactions });
      }),
    );
  };
}
