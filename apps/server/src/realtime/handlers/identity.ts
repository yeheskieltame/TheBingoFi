/** identity:hello and wallet sign-in (EIP-4361 challenges, see ../../identity/siwe.ts). */

import type {
  IdentityHelloAckData,
  IdentityHelloPayload,
  WalletLinkAckData,
  WalletLinkPayload,
  WalletLoginAckData,
  WalletLoginPayload,
  WalletNonceAckData,
  WalletNoncePayload,
} from "@thebingofi/protocol";
import { serverError } from "../../errors.ts";
import { isAllowedOrigin } from "../../origins.ts";
import { payOwedQuestPoints } from "../progress.ts";
import { findActiveSeat, setPlayerWallet } from "../rooms.ts";
import { broadcastLobby } from "../matchFlow.ts";
import {
  accountChannel,
  challengeOwner,
  challengeOwners,
  ensureAccountId,
  mintGuardsByServer,
  safeHandler,
} from "../sockets.ts";
import type { RealtimeContext, RealtimeSocket } from "../types.ts";
import { validateSignature, validateSignedMessage, validateWalletAddress, validateWalletPurpose } from "../validate.ts";

export function identityHandlers(ctx: RealtimeContext): (socket: RealtimeSocket) => void {
  const { io, identity, points, referrals, challenges, allowedOrigins, claimReferral } = ctx;
  const { holdsLiveSeat, releaseFinishedRoom } = ctx.lifecycle;
  return (socket) => {
    socket.on(
      "identity:hello",
      safeHandler<IdentityHelloPayload, IdentityHelloAckData>(async (payload, ack) => {
        const token = typeof payload?.token === "string" ? payload.token : undefined;
        const known = token ? await identity.resolveToken(token) : undefined;
        // A seat belongs to the account that took it: switching mid-match would
        // credit the match to one account and leave the other unable to resume.
        if (holdsLiveSeat(socket) && known?.playerId !== socket.data.accountId) {
          throw serverError("ALREADY_IN_ROOM", "Finish or leave the match before switching accounts");
        }
        if (!known) mintGuardsByServer.get(io)?.(socket);
        const { playerId, token: resolvedToken, wallet } = await identity.hello(token);
        // Mid-connection re-hellos that switch sessions are a designed flow
        // now (Phase 17: the client re-handshakes whenever its active
        // session changes) - when the resolved account changes, drop the
        // previous account's channel, exactly like wallet:login below:
        // quest:completed is targeted per account (see accountChannel), and
        // this socket is no longer that account.
        const previousAccountId = socket.data.accountId;
        if (previousAccountId && previousAccountId !== playerId) {
          // A finished room's seat stays with the account that played it.
          await releaseFinishedRoom(socket);
          socket.leave(accountChannel(previousAccountId));
        }
        socket.data.accountId = playerId;
        // The socket's wallet is the account's, always: a re-hello as another
        // account must not keep the previous wallet (its NFTs would serve
        // both), and a wallet-bound reconnect gets its wallet back unsigned.
        socket.data.walletAddress = wallet ?? undefined;
        socket.join(accountChannel(playerId));
        await points
          .touchActivity(playerId)
          .catch((err: unknown) => console.error("[realtime] activity write failed:", err));
        // `wallet` is additive (Phase 17): the client needs to know whether
        // the token it just presented belongs to a guest or to a
        // wallet-bound account, since a wallet-bound one may only be
        // PRESENTED while that wallet is connected - something only the
        // client can see.
        ack({ ok: true, playerId, token: resolvedToken, wallet });
      }),
    );

    // -- wallet (EIP-4361 challenges, see ../identity/siwe.ts) ------------

    socket.on(
      "wallet:nonce",
      safeHandler<WalletNoncePayload, WalletNonceAckData>((payload, ack) => {
        const address = validateWalletAddress(payload?.address);
        const purpose = validateWalletPurpose(payload?.purpose);
        // The SIWE domain is the page the user is on; only an allowlisted
        // one may be named, so a phishing origin can never get a message.
        const origin = socket.handshake.headers.origin;
        if (!isAllowedOrigin(origin, allowedOrigins)) {
          throw serverError("ORIGIN_NOT_ALLOWED", "Wallet sign-in needs an allowlisted Origin");
        }
        ack({ ok: true, ...challenges.issue({ owner: challengeOwner(socket), purpose, address, origin }) });
      }),
    );

    socket.on(
      "wallet:link",
      safeHandler<WalletLinkPayload, WalletLinkAckData>(async (payload, ack) => {
        const message = validateSignedMessage(payload?.message);
        const signature = validateSignature(payload?.signature);
        const owner = challengeOwners(socket);
        const linkedAddress = await challenges.verify({ owner, purpose: "link", message, signature });

        // Persist the link to the stable account (../identity/identity.ts):
        // throws WALLET_ALREADY_LINKED (wallet on another account) or
        // ACCOUNT_ALREADY_LINKED (account on another wallet). wallet:link may
        // come before any room, so this may create the socket's account.
        const accountId = await ensureAccountId(socket, identity);
        await identity.linkWallet(accountId, linkedAddress);

        socket.data.walletAddress = linkedAddress;
        ack({ ok: true, address: linkedAddress });
        // Quests finished as a guest pay their BP now that the account can earn them.
        await payOwedQuestPoints(io, accountId).catch((err: unknown) =>
          console.error(`[realtime] owed quest BP for ${accountId} failed:`, err),
        );

        // Only this account's own seat takes the wallet - whichever tab holds it.
        const seat = findActiveSeat(accountId);
        if (seat) {
          setPlayerWallet(seat.room, seat.player.playerId, linkedAddress);
          broadcastLobby(io, seat.room);
        }
      }),
    );

    socket.on(
      "wallet:login",
      safeHandler<WalletLoginPayload, WalletLoginAckData>(async (payload, ack) => {
        const message = validateSignedMessage(payload?.message);
        const signature = validateSignature(payload?.signature);

        // Switching accounts mid-room would misattribute the rest of the
        // match (quests, progression, streak). Checked before the challenge
        // is consumed, so the same signature works after room:leave; and
        // again after, in case a room was joined while verifying.
        const refuseInRoom = (): void => {
          if (holdsLiveSeat(socket)) {
            throw serverError("WALLET_LOGIN_IN_ROOM", "Leave the room before signing in with a wallet");
          }
        };
        refuseInRoom();
        const owner = challengeOwners(socket);
        const address = await challenges.verify({ owner, purpose: "login", message, signature });
        refuseInRoom();
        // A finished room's seat stays with the account that played it.
        await releaseFinishedRoom(socket);

        // Throws WALLET_NO_ACCOUNT when nothing is linked (login never
        // creates an account). The acked token is rotated; the old one is dead.
        const result = await identity.loginByWallet(address);
        // Non-null by construction: loginByWallet only resolves for a linked address.
        const wallet = result.wallet!;

        // Sockets still bound to this account hold the token just rotated
        // away (another device, or whoever stole it) - they go too, told why
        // first (the notice is flushed before the close).
        const kicked = io.in(accountChannel(result.playerId)).except(socket.id);
        kicked.emit("session:notice", { code: "SIGNED_IN_ELSEWHERE" });
        kicked.disconnectSockets(true);

        // Drop the previous account's channel: this socket is no longer that
        // account and must not keep receiving its quest:completed events.
        const previousAccountId = socket.data.accountId;
        if (previousAccountId && previousAccountId !== result.playerId) {
          socket.leave(accountChannel(previousAccountId));
        }
        socket.data.accountId = result.playerId;
        socket.data.walletAddress = wallet;
        socket.join(accountChannel(result.playerId));

        // The guest this device used until now is left behind: a referral it claimed moves to the
        // account signed in to when that one can still take it, and never counts for the guest.
        if (previousAccountId && previousAccountId !== result.playerId) {
          try {
            const code = (await identity.walletOf(previousAccountId))
              ? null
              : await referrals.release(previousAccountId);
            if (code) await claimReferral(result.playerId, code);
          } catch (err) {
            console.error(`[realtime] moving a referral to ${result.playerId} failed:`, err);
          }
        }
        ack({ ok: true, playerId: result.playerId, token: result.token, wallet });
      }),
    );

    // A challenge held by the account outlives this socket (it expires on its own).
    socket.on("disconnect", () => challenges.drop(socket.id));
  };
}
