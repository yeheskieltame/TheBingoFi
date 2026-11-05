/**
 * Backend entrypoint.
 *
 * Boots the realtime server (Socket.IO room/matchmaking/guest-play layer,
 * see server/src/realtime/) on a plain node:http server. It re-exports
 * nothing of its own: the wire contract lives in @thebingofi/protocol and
 * the pure game rules (engine, daily challenge, quests) in
 * @thebingofi/engine, so consumers that want the library surface without
 * running a server import those packages directly.
 */
import { createServer } from "node:http";

import { createHttpHandler, shouldUpgrade } from "./api/http.ts";
import { createDefaultSkillService } from "./chain/defaultVerifier.ts";
import { migrate } from "./db/migrate.ts";
import { createDefaultFaucet } from "./faucet/faucet.ts";
import { pool } from "./db/pool.ts";
import { reloadLiveOps } from "./liveops/liveOps.ts";
import { createIdentityStore } from "./identity/identity.ts";
import { createPlazaStore } from "./plaza/plaza.ts";
import { createPointsStore } from "./points/pointsStore.ts";
import { CLUBHOUSE_CHANNEL, createRealtimeServer } from "./realtime/server.ts";
import { createReferralStore } from "./referral/referralStore.ts";
import { createActivityStore } from "./social/activityStore.ts";

// Boot only when run directly (node src/index.ts), not when imported as a library.
if (import.meta.main) {
  // Versioned migrations (db/migrate.ts); no-op without DATABASE_URL. Awaited
  // before listening so no request races a missing table, and a failed
  // migration exits the process instead of serving a half-migrated schema.
  if (process.env.NODE_ENV === "production" && !pool) {
    // In-memory stores would silently reset accounts, quests and streaks on every restart.
    console.error("DATABASE_URL is required in production");
    process.exit(1);
  }
  await migrate(pool);
  // The back office's quest catalog and BP values (liveops/liveOps.ts).
  await reloadLiveOps(pool);

  const PORT = Number(process.env.PORT ?? 3001);
  // One shared Plaza store for both HTTP (GET /plaza/recent) and realtime
  // (plaza:send/plaza:history) layers - both see the same message history.
  // See plaza/plaza.ts and api/http.ts for the per-instance rate-limit
  // isolation vs shared backend semantics.
  const plazaStore = createPlazaStore();
  // Likewise one shared identity store for both layers: the realtime side
  // writes the wallet link (wallet:link) and reads it back (wallet:login,
  // identity:hello), the HTTP side probes it (GET /wallet/:address). With
  // the in-memory backend (no DATABASE_URL) two separate stores would never
  // see each other's accounts at all - see identity/identity.ts.
  const identityStore = createIdentityStore();
  // And one Bingo Points store: realtime writes awards, HTTP serves /points/*.
  const pointsStore = createPointsStore(identityStore);
  // Realtime writes claims, HTTP serves /referral/me.
  const referralStore = createReferralStore();
  // Realtime writes match/quest cards, HTTP writes Daily cards; one store so both reach the feed.
  const activityStore = createActivityStore();
  // DI wiring: neither the HTTP nor the realtime layer builds a viem client
  // itself. One SkillService (one client, one catalog cache) backs
  // GET /metadata/:id.json, loadout:set and match start. Undefined (chain
  // not configured) means "standard" rooms are rejected and the metadata
  // route answers 503, rather than the server failing to boot.
  const skills = createDefaultSkillService();
  if (!skills) {
    console.warn(
      'Chain not configured (REGISTRY_ADDRESS/COLLECTION_ADDRESS env or a committed deployment in @thebingofi/chain) — "standard" mode rooms are unavailable.',
    );
  }
  // `shouldUpgrade`: only Socket.IO's path switches protocols (api/http.ts).
  const httpServer = createServer(
    { shouldUpgradeCallback: shouldUpgrade },
    createHttpHandler({
      resolveSkill: skills?.getSkill,
      plazaStore,
      identityStore,
      pointsStore,
      referralStore,
      activityStore,
      faucet: createDefaultFaucet(),
      admin: {
        // The back office deletes Plaza posts over HTTP; open Clubhouse screens hear it through Socket.IO.
        onPlazaRemoved: (ids) => {
          for (const messageId of ids) io.to(CLUBHOUSE_CHANNEL).emit("plaza:hidden", { messageId });
        },
      },
    }),
  );
  const io = createRealtimeServer(httpServer, {
    verifyLoadout: skills?.verifyLoadout,
    resolveLoadout: skills?.resolveLoadout,
    plazaStore,
    identity: identityStore,
    pointsStore,
    referralStore,
    activityStore,
  });
  httpServer.listen(PORT, () => {
    console.log(`TheBingoFi realtime server ready on :${PORT}`);
  });
}
