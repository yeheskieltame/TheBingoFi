/**
 * Opt-in back office tests against a REAL Postgres, end to end over HTTP:
 * sign-in, sessions, role gates, every write and its audit row, the
 * overview numbers, search, season rollover and the announcement.
 *
 * SKIPPED BY DEFAULT. Needs RUN_DB_TESTS=1 and DATABASE_URL pointing at a
 * scratch database; everything runs in its own `admin_test` schema (dropped
 * and recreated), so it never touches db.test.ts's tables:
 *
 *   RUN_DB_TESTS=1 DATABASE_URL=postgres://postgres:t@localhost:55441/postgres \
 *     node --test src/admin/admin.db.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type {
  AdminAdminListResponse,
  AdminAuditListResponse,
  AdminClubListResponse,
  AdminClubRow,
  AdminFlagListResponse,
  AdminFlagRow,
  AdminMatchListResponse,
  AdminOverviewResponse,
  AdminPlayerDetailResponse,
  AdminPlayerListResponse,
  AdminPlayerRow,
  AdminPlazaListResponse,
  AdminPointsOverviewResponse,
  AdminQuestListResponse,
  AdminReferralsResponse,
  AdminSeasonListResponse,
  AdminSeasonRow,
  AdminSessionResponse,
  AdminSettingsResponse,
  AdminSkillMetaListResponse,
  AnnouncementResponse,
  AnnouncementView,
  QuestDef,
} from "@thebingofi/protocol";
import { POINTS_CONFIG } from "@thebingofi/engine/points";
import { exampleQuests } from "@thebingofi/engine/quest";

import { createHttpHandler } from "../api/http.ts";
import { createLeaderboardStore } from "../api/dailyLeaderboard.ts";
import { migrate } from "../db/migrate.ts";
import { createIdentityStore } from "../identity/identity.ts";
import type { SignatureVerifier } from "../identity/siwe.ts";
import { getActiveQuests, getPointsConfig, getSkillMeta } from "../liveops/liveOps.ts";
import { hashSessionToken } from "./auth.ts";

const DATABASE_URL = process.env.DATABASE_URL;
const RUN = process.env.RUN_DB_TESTS === "1" && !!DATABASE_URL;
const skip = RUN ? false : "set RUN_DB_TESTS=1 and DATABASE_URL to a scratch Postgres database to run these";

const SCHEMA = "admin_test";
const ADMIN_ORIGIN = "https://admin.thebingofi.xyz";
const NOW = new Date("2026-10-06T12:00:00.000Z");
const HOUR = 3_600_000;

type Envelope<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

const eoaVerifier: SignatureVerifier = {
  verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
};

test("admin.db.test.ts", { skip }, async (t) => {
  const pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${SCHEMA}` });
  await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await pool.query(`CREATE SCHEMA ${SCHEMA}`);
  await migrate(pool);
  // Migration 003 seeds S1 at the real now(); pin it before the fixed test clock or season ordering breaks once wall time passes NOW.
  await pool.query(`UPDATE seasons SET starts_at = $1 WHERE id = 'S1'`, [new Date(NOW.getTime() - 24 * HOUR)]);

  let clock = NOW;
  /** What the handler told the realtime layer to drop from open Plaza screens. */
  const removedFromPlaza: string[] = [];
  const owner = privateKeyToAccount(generatePrivateKey());
  const adminAccount = privateKeyToAccount(generatePrivateKey());
  const viewerAccount = privateKeyToAccount(generatePrivateKey());
  const stranger = privateKeyToAccount(generatePrivateKey());

  const server = createServer(
    createHttpHandler({
      identityStore: createIdentityStore(undefined),
      leaderboardStore: createLeaderboardStore(undefined),
      dailySalt: "admin-db-test",
      allowedOrigins: [ADMIN_ORIGIN],
      admin: {
        pool,
        signatureVerifier: eoaVerifier,
        adminWallets: owner.address.toUpperCase().replace("0X", "0x"),
        now: () => clock,
        liveRoomStats: () => ({ rooms: 3, players: 5 }),
        onPlazaRemoved: (messageIds) => removedFromPlaza.push(...messageIds),
        resolveSkill: async (skillId) => (skillId < 100 ? { skillId } : undefined),
      },
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.end();
  });

  async function call<T>(
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; origin?: string | null } = {},
  ): Promise<{ status: number; body: Envelope<T>; headers: Headers }> {
    const origin = opts.origin === undefined ? ADMIN_ORIGIN : opts.origin;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(origin === null ? {} : { origin }),
        ...(opts.token === undefined ? {} : { authorization: `Bearer ${opts.token}` }),
        ...(opts.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: (await res.json()) as Envelope<T>, headers: res.headers };
  }

  async function data<T>(
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; origin?: string | null } = {},
  ): Promise<T> {
    const res = await call<T>(method, path, opts);
    assert.equal(res.body.ok, true, `${method} ${path}: ${JSON.stringify(res.body)}`);
    assert.equal(res.status, 200);
    return (res.body as { data: T }).data;
  }

  async function expectError(
    res: Promise<{ status: number; body: Envelope<unknown> }>,
    status: number,
    code: string,
  ): Promise<void> {
    const { status: actual, body } = await res;
    assert.equal(body.ok, false, JSON.stringify(body));
    assert.equal(actual, status, JSON.stringify(body));
    if (!body.ok) assert.equal(body.code, code);
  }

  async function login(account: PrivateKeyAccount): Promise<AdminSessionResponse> {
    const { message } = await data<{ message: string }>("POST", "/admin/auth/nonce", {
      body: { address: account.address },
    });
    const signature = await account.signMessage({ message });
    return data<AdminSessionResponse>("POST", "/admin/auth/login", { body: { message, signature } });
  }

  async function auditCount(action?: string): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_audit WHERE $1::text IS NULL OR action = $1`,
      [action ?? null],
    );
    return rows[0]!.n;
  }

  async function lastAudit(): Promise<{
    admin_wallet: string;
    action: string;
    target: string | null;
    detail: Record<string, unknown>;
  }> {
    const { rows } = await pool.query(
      `SELECT admin_wallet, action, target, detail FROM admin_audit ORDER BY id DESC LIMIT 1`,
    );
    return rows[0];
  }

  /** Runs `fn` and asserts it added exactly one audit row with this action and target. */
  async function audited<T>(action: string, target: string | null, by: string, fn: () => Promise<T>): Promise<T> {
    const before = await auditCount();
    const result = await fn();
    assert.equal(await auditCount(), before + 1, `${action}: exactly one audit row`);
    const row = await lastAudit();
    assert.equal(row.action, action);
    assert.equal(row.admin_wallet, by);
    if (target !== null) assert.equal(row.target, target);
    return result;
  }

  async function noAudit(fn: () => Promise<unknown>): Promise<void> {
    const before = await auditCount();
    await fn();
    assert.equal(await auditCount(), before, "a refused write leaves no audit row");
  }

  async function insertPlayer(p: {
    nickname?: string | null;
    wallet?: string | null;
    createdAt: string | Date;
    id?: string;
  }): Promise<string> {
    const id = p.id ?? randomUUID();
    await pool.query(
      `INSERT INTO players (id, token_hash, nickname, wallet, created_at, last_seen_at) VALUES ($1, $2, $3, $4, $5, $5)`,
      [id, `hash-${id}`, p.nickname ?? null, p.wallet ?? null, p.createdAt],
    );
    return id;
  }

  async function activity(accountId: string, ...days: string[]): Promise<void> {
    for (const day of days)
      await pool.query(`INSERT INTO activity_days (account_id, day) VALUES ($1, $2)`, [accountId, day]);
  }

  async function insertMatch(m: {
    endedAt: string;
    botLevel?: number;
    participants: readonly { id: string; won: boolean }[];
  }): Promise<string> {
    const id = randomUUID();
    const ended = new Date(m.endedAt);
    await pool.query(
      `INSERT INTO match_results (id, room_code, mode, bot_level, calls, end_reason, started_at, ended_at)
       VALUES ($1, 'ROOMCODE', 'casual', $2, 14, 'bingo', $3, $4)`,
      [id, m.botLevel ?? null, new Date(ended.getTime() - 90_000), ended],
    );
    for (const p of m.participants) {
      await pool.query(
        `INSERT INTO match_participants (match_id, account_id, won, forfeited) VALUES ($1, $2, $3, false)`,
        [id, p.id, p.won],
      );
    }
    return id;
  }

  async function award(accountId: string, seasonId: string, delta: number): Promise<void> {
    await pool.query(
      `INSERT INTO points_ledger (account_id, season_id, delta, kind, source_id) VALUES ($1, $2, $3, 'match_won', $4)`,
      [accountId, seasonId, delta, `test:${randomUUID()}`],
    );
    await pool.query(
      `INSERT INTO points_balances (account_id, season_id, balance) VALUES ($1, $2, $3)
       ON CONFLICT (account_id, season_id) DO UPDATE SET balance = points_balances.balance + EXCLUDED.balance`,
      [accountId, seasonId, delta],
    );
  }

  async function balance(accountId: string, seasonId: string): Promise<number> {
    const { rows } = await pool.query<{ balance: number }>(
      `SELECT balance FROM points_balances WHERE account_id = $1 AND season_id = $2`,
      [accountId, seasonId],
    );
    return rows[0]?.balance ?? 0;
  }

  const ownerWallet = owner.address.toLowerCase();
  const adminWallet = adminAccount.address.toLowerCase();
  const viewerWallet = viewerAccount.address.toLowerCase();
  let ownerToken = "";
  let adminToken = "";
  let viewerToken = "";

  // -- auth ---------------------------------------------------------------------

  await t.test(
    "owner from ADMIN_WALLETS signs in: 12h session, only the token hash stored, login audited",
    async () => {
      const session = await audited("auth.login", ownerWallet, ownerWallet, () => login(owner));
      assert.equal(session.wallet, ownerWallet);
      assert.equal(session.role, "owner");
      assert.equal(session.expiresAt, new Date(NOW.getTime() + 12 * HOUR).toISOString());
      ownerToken = session.token;

      const { rows } = await pool.query(`SELECT token_hash, wallet FROM admin_sessions`);
      assert.deepEqual(rows, [{ token_hash: hashSessionToken(session.token), wallet: ownerWallet }]);
      assert.deepEqual(await data("GET", "/admin/me", { token: ownerToken }), { wallet: ownerWallet, role: "owner" });
    },
  );

  await t.test("nonce needs an allowlisted Origin and a valid address", async () => {
    await expectError(
      call("POST", "/admin/auth/nonce", { body: { address: owner.address }, origin: null }),
      403,
      "ORIGIN_NOT_ALLOWED",
    );
    await expectError(call("POST", "/admin/auth/nonce", { body: { address: "0x12" } }), 400, "INVALID_PAYLOAD");
  });

  await t.test("a wrong signature is 401 WALLET_SIGNATURE_INVALID; the nonce is then spent", async () => {
    const { message } = await data<{ message: string }>("POST", "/admin/auth/nonce", {
      body: { address: owner.address },
    });
    const signature = await stranger.signMessage({ message });
    await expectError(
      call("POST", "/admin/auth/login", { body: { message, signature } }),
      401,
      "WALLET_SIGNATURE_INVALID",
    );
    const good = await owner.signMessage({ message });
    await expectError(
      call("POST", "/admin/auth/login", { body: { message, signature: good } }),
      401,
      "WALLET_NONCE_MISSING",
    );
  });

  await t.test("a wallet that is not an admin is 403 FORBIDDEN and gets no session", async () => {
    const before = (await pool.query(`SELECT count(*)::int AS n FROM admin_sessions`)).rows[0].n;
    const { message } = await data<{ message: string }>("POST", "/admin/auth/nonce", {
      body: { address: stranger.address },
    });
    const signature = await stranger.signMessage({ message });
    await noAudit(() =>
      expectError(call("POST", "/admin/auth/login", { body: { message, signature } }), 403, "FORBIDDEN"),
    );
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM admin_sessions`)).rows[0].n, before);
  });

  await t.test("missing, unknown and expired sessions are 401 UNAUTHORIZED", async () => {
    await expectError(call("GET", "/admin/overview"), 401, "UNAUTHORIZED");
    await expectError(call("GET", "/admin/overview", { token: "nope" }), 401, "UNAUTHORIZED");
    const expired = "expired-token";
    await pool.query(`INSERT INTO admin_sessions (token_hash, wallet, expires_at) VALUES ($1, $2, $3)`, [
      hashSessionToken(expired),
      ownerWallet,
      new Date(NOW.getTime() - 1000),
    ]);
    await expectError(call("GET", "/admin/me", { token: expired }), 401, "UNAUTHORIZED");
  });

  await t.test("owner adds an admin and a viewer (audited); both sign in with their role", async () => {
    const added = await audited("admin.add", adminWallet, ownerWallet, () =>
      data<{ wallet: string; role: string; fromEnv: boolean }>("POST", "/admin/admins", {
        token: ownerToken,
        body: { wallet: adminAccount.address, role: "admin" },
      }),
    );
    assert.deepEqual([added.wallet, added.role, added.fromEnv], [adminWallet, "admin", false]);
    await audited("admin.add", viewerWallet, ownerWallet, () =>
      data("POST", "/admin/admins", { token: ownerToken, body: { wallet: viewerAccount.address, role: "viewer" } }),
    );
    await noAudit(() =>
      expectError(
        call("POST", "/admin/admins", { token: ownerToken, body: { wallet: owner.address, role: "admin" } }),
        409,
        "INVALID_PAYLOAD",
      ),
    );

    adminToken = (await login(adminAccount)).token;
    const viewer = await login(viewerAccount);
    assert.equal(viewer.role, "viewer");
    viewerToken = viewer.token;
  });

  await t.test("role gates: viewer reads only; admin can't touch admins or seasons", async () => {
    const someone = await insertPlayer({ nickname: "gate", createdAt: NOW });
    await data("GET", "/admin/overview", { token: viewerToken });
    await noAudit(async () => {
      await expectError(
        call("POST", `/admin/players/${someone}/ban`, { token: viewerToken, body: { reason: "x" } }),
        403,
        "FORBIDDEN",
      );
      await expectError(
        call("POST", "/admin/announcement", { token: viewerToken, body: { textEn: "a", textKo: "b" } }),
        403,
        "FORBIDDEN",
      );
      await expectError(
        call("POST", "/admin/admins", { token: adminToken, body: { wallet: stranger.address, role: "viewer" } }),
        403,
        "FORBIDDEN",
      );
      await expectError(
        call("POST", "/admin/seasons", { token: adminToken, body: { id: "S9", name: "x" } }),
        403,
        "FORBIDDEN",
      );
      await expectError(call("POST", "/admin/seasons/S1/close", { token: adminToken }), 403, "FORBIDDEN");
    });
    await pool.query(`DELETE FROM players WHERE id = $1`, [someone]);
  });

  // -- overview -------------------------------------------------------------------

  await t.test("overview: zeros and null retention on an empty database", async () => {
    const o = await data<AdminOverviewResponse>("GET", "/admin/overview", { token: viewerToken });
    assert.equal(o.totalAccounts, 0);
    assert.equal(o.dau, 0);
    assert.equal(o.d1Retention, null);
    assert.equal(o.d7Retention, null);
    assert.equal(o.seasonId, "S1");
    assert.equal(o.liveRooms, 3);
    assert.equal(o.livePlayers, 5);
  });

  const ids: Record<string, string> = {};

  await t.test("overview: every KPI on seeded rows", async () => {
    ids.a = await insertPlayer({ nickname: "Alpha", wallet: `0x${"a".repeat(40)}`, createdAt: "2026-10-05T08:00:00Z" });
    ids.b = await insertPlayer({ nickname: "Bravo", createdAt: "2026-10-05T20:00:00Z" });
    ids.c = await insertPlayer({ nickname: "Charlie", createdAt: "2026-09-29T10:00:00Z" });
    ids.d = await insertPlayer({ nickname: "Delta", wallet: `0x${"d".repeat(40)}`, createdAt: "2026-10-06T06:00:00Z" });
    ids.e = await insertPlayer({ nickname: "Echo 50%", createdAt: "2026-08-01T00:00:00Z" });
    ids.f = await insertPlayer({ nickname: "Foxtrot", createdAt: "2026-07-01T00:00:00Z" });
    await activity(ids.a!, "2026-10-06", "2026-10-05");
    await activity(ids.b!, "2026-10-05");
    await activity(ids.c!, "2026-10-06");
    await activity(ids.d!, "2026-10-06");
    await activity(ids.e!, "2026-10-01", "2026-09-10");
    await activity(ids.f!, "2026-09-08", "2026-09-01");

    ids.m1 = await insertMatch({
      endedAt: "2026-10-06T10:00:00Z",
      participants: [
        { id: ids.a!, won: true },
        { id: ids.b!, won: false },
      ],
    });
    ids.m2 = await insertMatch({
      endedAt: "2026-10-06T11:00:00Z",
      botLevel: 3,
      participants: [{ id: ids.a!, won: false }],
    });
    ids.m3 = await insertMatch({ endedAt: "2026-10-04T11:00:00Z", participants: [{ id: ids.c!, won: true }] });

    await award(ids.a!, "S1", 10);
    await award(ids.d!, "S1", 5);
    await pool.query(
      `INSERT INTO points_ledger (account_id, season_id, delta, kind, source_id, reason) VALUES ($1, 'S1', -3, 'admin_adjust', 'seed:neg', 'seed')`,
      [ids.a],
    );
    await pool.query(`UPDATE points_balances SET balance = balance - 3 WHERE account_id = $1`, [ids.a]);

    await pool.query(
      `INSERT INTO account_flags (account_id, kind, detail, status) VALUES ($1, 'win_trading', '{"matches":3}', 'open'),
       ($2, 'speed', '{}', 'open'), ($3, 'speed', '{}', 'dismissed')`,
      [ids.a, ids.b, ids.c],
    );

    const o = await data<AdminOverviewResponse>("GET", "/admin/overview", { token: viewerToken });
    assert.deepEqual(o, {
      dau: 3,
      wau: 5,
      mau: 6,
      newAccounts24h: 2,
      walletLinkedAccounts: 2,
      totalAccounts: 6,
      matches24h: 2,
      botMatches24h: 1,
      liveRooms: 3,
      livePlayers: 5,
      seasonId: "S1",
      bpIssuedSeason: 15,
      d1Retention: 0.5,
      d7Retention: 1,
      openFlags: 2,
    });
  });

  // -- players ----------------------------------------------------------------------

  await t.test(
    "player search: nickname (case-insensitive), wallet prefix, exact id; wildcards are literal",
    async () => {
      const search = async (q: string): Promise<string[]> =>
        (
          await data<AdminPlayerListResponse>("GET", `/admin/players?q=${encodeURIComponent(q)}`, {
            token: viewerToken,
          })
        ).players.map((p) => p.nickname ?? "");
      assert.deepEqual(await search("alp"), ["Alpha"]);
      assert.deepEqual(await search(`0X${"D".repeat(10)}`), ["Delta"]);
      assert.deepEqual(await search(ids.c!.toUpperCase()), ["Charlie"]);
      assert.deepEqual(await search("50%"), ["Echo 50%"]);
      assert.deepEqual(await search("%"), ["Echo 50%"]);
      assert.deepEqual(await search("zzz"), []);

      const all = await data<AdminPlayerListResponse>("GET", "/admin/players", { token: viewerToken });
      assert.deepEqual(
        all.players.map((p) => p.nickname),
        ["Delta", "Bravo", "Alpha", "Charlie", "Echo 50%", "Foxtrot"],
      );
      assert.equal(all.nextCursor, null);
      const alpha = all.players.find((p) => p.id === ids.a)!;
      assert.equal(alpha.seasonBalance, 7);
      assert.equal(alpha.wallet, `0x${"a".repeat(40)}`);
      assert.equal(alpha.banned, false);
    },
  );

  await t.test("player list pages by created_at then id, without gaps or repeats", async () => {
    // 60 players sharing one timestamp: only the id tiebreak orders them.
    const tied = new Date("2026-06-01T00:00:00.123456Z");
    const extra: string[] = [];
    for (let i = 0; i < 60; i++) extra.push(await insertPlayer({ nickname: `bulk${i}`, createdAt: tied }));
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const path: string = `/admin/players${cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`}`;
      const res: AdminPlayerListResponse = await data<AdminPlayerListResponse>("GET", path, { token: viewerToken });
      seen.push(...res.players.map((p) => p.id));
      cursor = res.nextCursor;
      pages += 1;
    } while (cursor !== null);
    assert.equal(pages, 2);
    assert.equal(seen.length, 66);
    assert.equal(new Set(seen).size, 66);
    await expectError(call("GET", "/admin/players?cursor=garbage", { token: viewerToken }), 400, "INVALID_PAYLOAD");
    await pool.query(`DELETE FROM players WHERE id = ANY($1::uuid[])`, [extra]);
  });

  await t.test(
    "player detail: progression with the season balance, ledger, matches with participants, flags",
    async () => {
      await pool.query(
        `INSERT INTO progression (player_id, xp, season_points, wins, matches_played) VALUES ($1, 250, 999, 4, 9)`,
        [ids.a],
      );
      const detail = await data<AdminPlayerDetailResponse>("GET", `/admin/players/${ids.a}`, { token: viewerToken });
      assert.equal(detail.player.nickname, "Alpha");
      assert.equal(detail.player.matchesPlayed, 9);
      assert.equal(detail.player.wins, 4);
      assert.equal(detail.progression.xp, 250);
      assert.equal(detail.progression.seasonPoints, 7, "the running season balance, not progression.season_points");
      assert.equal(typeof detail.progression.level, "number");
      assert.deepEqual(
        detail.ledger.map((row) => [row.delta, row.kind, row.reason]),
        [
          [-3, "admin_adjust", "seed"],
          [10, "match_won", undefined],
        ],
      );
      assert.deepEqual(
        detail.matches.map((m) => m.id),
        [ids.m2, ids.m1],
      );
      const m1 = detail.matches.find((m) => m.id === ids.m1)!;
      assert.equal(m1.durationMs, 90_000);
      assert.deepEqual(
        m1.participants.map((p) => [p.nickname, p.won]),
        [
          ["Alpha", true],
          ["Bravo", false],
        ],
      );
      assert.equal(detail.matches.find((m) => m.id === ids.m2)!.botLevel, 3);
      assert.deepEqual(
        detail.flags.map((f) => [f.kind, f.detail]),
        [["win_trading", { matches: 3 }]],
      );

      await expectError(call("GET", `/admin/players/${randomUUID()}`, { token: viewerToken }), 404, "NOT_FOUND");
      await expectError(call("GET", "/admin/players/not-a-uuid", { token: viewerToken }), 400, "INVALID_PAYLOAD");
    },
  );

  await t.test("ban and unban: audited, reason required, unknown player 404", async () => {
    const banned = await audited("player.ban", ids.b!, adminWallet, () =>
      data<AdminPlayerRow>("POST", `/admin/players/${ids.b}/ban`, {
        token: adminToken,
        body: { reason: "  win trading " },
      }),
    );
    assert.equal(banned.banned, true);
    assert.equal(banned.banReason, "win trading");
    const row = await pool.query(`SELECT banned_at FROM players WHERE id = $1`, [ids.b]);
    assert.deepEqual(row.rows[0].banned_at, NOW);
    assert.deepEqual((await lastAudit()).detail, { reason: "win trading" });

    await noAudit(async () => {
      await expectError(
        call("POST", `/admin/players/${ids.b}/ban`, { token: adminToken, body: { reason: "" } }),
        400,
        "INVALID_PAYLOAD",
      );
      await expectError(
        call("POST", `/admin/players/${randomUUID()}/ban`, { token: adminToken, body: { reason: "x" } }),
        404,
        "NOT_FOUND",
      );
    });

    const unbanned = await audited("player.unban", ids.b!, adminWallet, () =>
      data<AdminPlayerRow>("POST", `/admin/players/${ids.b}/unban`, { token: adminToken }),
    );
    assert.equal(unbanned.banned, false);
    assert.equal(unbanned.banReason, null);
  });

  await t.test("points adjust: wallet-linked only, never below 0, ledger + balance + audit together", async () => {
    await noAudit(async () => {
      await expectError(
        call("POST", `/admin/players/${ids.b}/points`, { token: adminToken, body: { delta: 5, reason: "gift" } }),
        409,
        "WALLET_NOT_LINKED",
      );
      await expectError(
        call("POST", `/admin/players/${ids.a}/points`, { token: adminToken, body: { delta: -8, reason: "fix" } }),
        409,
        "INVALID_PAYLOAD",
      );
      await expectError(
        call("POST", `/admin/players/${ids.a}/points`, { token: adminToken, body: { delta: 0, reason: "fix" } }),
        400,
        "INVALID_PAYLOAD",
      );
    });
    assert.equal(await balance(ids.a!, "S1"), 7, "a refused adjust changes nothing");

    const up = await audited("player.points", ids.a!, adminWallet, () =>
      data<AdminPlayerRow>("POST", `/admin/players/${ids.a}/points`, {
        token: adminToken,
        body: { delta: 13, reason: "event prize" },
      }),
    );
    assert.equal(up.seasonBalance, 20);
    const audit = await lastAudit();
    assert.equal(audit.detail.delta, 13);
    const sourceId = String(audit.detail.sourceId);
    assert.match(sourceId, /^admin:[0-9a-f-]{36}$/);

    const ledger = await pool.query(`SELECT delta, kind, source_id, reason FROM points_ledger WHERE source_id = $1`, [
      sourceId,
    ]);
    assert.deepEqual(ledger.rows, [{ delta: 13, kind: "admin_adjust", source_id: sourceId, reason: "event prize" }]);

    const down = await data<AdminPlayerRow>("POST", `/admin/players/${ids.a}/points`, {
      token: adminToken,
      body: { delta: -20, reason: "clawback" },
    });
    assert.equal(down.seasonBalance, 0, "exactly 0 is allowed");
    assert.equal(await balance(ids.a!, "S1"), 0);

    // A wallet account with no balance row yet starts from 0.
    ids.g = await insertPlayer({ nickname: "Golf", wallet: `0x${"6".repeat(40)}`, createdAt: NOW });
    const fresh = await data<AdminPlayerRow>("POST", `/admin/players/${ids.g}/points`, {
      token: adminToken,
      body: { delta: 2, reason: "welcome" },
    });
    assert.equal(fresh.seasonBalance, 2);
  });

  await t.test("rename: the game's nickname rule, audited with from/to", async () => {
    // An earlier post and feed card under the old name take the new one.
    const post = randomUUID();
    const card = randomUUID();
    await pool.query(
      `INSERT INTO plaza_messages (id, player_id, nickname, text, created_at) VALUES ($1, $2, 'Foxtrot', 'hi', $3)`,
      [post, ids.f, NOW],
    );
    await pool.query(
      `INSERT INTO activity_events (id, account_id, nickname, data, created_at) VALUES ($1, $2, 'Foxtrot', $3, $4)`,
      [card, ids.f, { kind: "level_up", level: 2 }, NOW],
    );
    const renamed = await audited("player.rename", ids.f!, adminWallet, () =>
      data<AdminPlayerRow>("POST", `/admin/players/${ids.f}/rename`, {
        token: adminToken,
        body: { nickname: " Fox " },
      }),
    );
    assert.equal(renamed.nickname, "Fox");
    assert.equal(renamed.nicknamePinned, true);
    assert.deepEqual((await lastAudit()).detail, { from: "Foxtrot", to: "Fox" });
    const shown = await pool.query(
      `SELECT (SELECT nickname FROM plaza_messages WHERE id = $1) AS post, (SELECT nickname FROM activity_events WHERE id = $2) AS card`,
      [post, card],
    );
    assert.deepEqual(shown.rows[0], { post: "Fox", card: "Fox" });
    await pool.query(`DELETE FROM plaza_messages WHERE id = $1`, [post]);
    await pool.query(`DELETE FROM activity_events WHERE id = $1`, [card]);

    // nickname: null unpins: the stored name stays until the player's next match replaces it.
    const unpinned = await audited("player.unpin", ids.f!, adminWallet, () =>
      data<AdminPlayerRow>("POST", `/admin/players/${ids.f}/rename`, { token: adminToken, body: { nickname: null } }),
    );
    assert.equal(unpinned.nickname, "Fox");
    assert.equal(unpinned.nicknamePinned, false);
    assert.deepEqual((await lastAudit()).detail, { nickname: "Fox" });
    await noAudit(() =>
      expectError(
        call("POST", `/admin/players/${ids.f}/rename`, { token: adminToken, body: { nickname: "a\u202Eb" } }),
        400,
        "INVALID_NICKNAME",
      ),
    );
  });

  // -- matches, flags, plaza --------------------------------------------------------

  await t.test("matches: newest first, filtered by account", async () => {
    const all = await data<AdminMatchListResponse>("GET", "/admin/matches", { token: viewerToken });
    assert.deepEqual(
      all.matches.map((m) => m.id),
      [ids.m2, ids.m1, ids.m3],
    );
    const forC = await data<AdminMatchListResponse>("GET", `/admin/matches?account=${ids.c}`, { token: viewerToken });
    assert.deepEqual(
      forC.matches.map((m) => m.id),
      [ids.m3],
    );
    await expectError(call("GET", "/admin/matches?account=nope", { token: viewerToken }), 400, "INVALID_PAYLOAD");
  });

  await t.test("flags: status filter, resolve is audited with the resolver, unknown 404", async () => {
    const open = await data<AdminFlagListResponse>("GET", "/admin/flags?status=open", { token: viewerToken });
    assert.equal(open.flags.length, 2);
    assert.ok(open.flags.every((f) => f.status === "open"));
    const target = open.flags.find((f) => f.accountId === ids.a)!;
    assert.equal(target.nickname, "Alpha");

    const resolved = await audited("flag.resolve", target.id, adminWallet, () =>
      data<AdminFlagRow>("POST", `/admin/flags/${target.id}`, { token: adminToken, body: { status: "actioned" } }),
    );
    assert.equal(resolved.status, "actioned");
    assert.equal(resolved.resolvedBy, adminWallet);
    assert.equal(resolved.resolvedAt, NOW.toISOString());
    assert.equal(
      (await data<AdminFlagListResponse>("GET", "/admin/flags?status=open", { token: viewerToken })).flags.length,
      1,
    );
    assert.equal((await data<AdminFlagListResponse>("GET", "/admin/flags", { token: viewerToken })).flags.length, 3);
    await expectError(
      call("POST", "/admin/flags/999999", { token: adminToken, body: { status: "dismissed" } }),
      404,
      "NOT_FOUND",
    );
    await expectError(
      call("POST", `/admin/flags/${target.id}`, { token: adminToken, body: { status: "open" } }),
      400,
      "INVALID_PAYLOAD",
    );
  });

  await t.test("plaza: newest first; delete takes the replies with it, audited", async () => {
    const post = randomUUID();
    const reply = randomUUID();
    const other = randomUUID();
    await pool.query(
      `INSERT INTO plaza_messages (id, player_id, nickname, text, skill_id, created_at, reply_to) VALUES
       ($1, NULL, 'Alpha', 'buy cheap gold', 3, '2026-10-06T09:00:00Z', NULL),
       ($2, NULL, 'Bravo', 'reply', NULL, '2026-10-06T09:01:00Z', $1),
       ($3, NULL, 'Charlie', 'gg', NULL, '2026-10-06T09:02:00Z', NULL)`,
      [post, reply, other],
    );
    const list = await data<AdminPlazaListResponse>("GET", "/admin/plaza", { token: viewerToken });
    assert.deepEqual(
      list.messages.map((m) => m.id),
      [other, reply, post],
    );
    const first = list.messages.find((m) => m.id === post)!;
    assert.deepEqual(first.attachment, { kind: "skill", skillId: 3 }, "legacy skillId normalized");
    assert.equal(list.messages.find((m) => m.id === reply)!.replyTo, post);

    const result = await audited("plaza.delete", post, adminWallet, () =>
      data<{ deleted: number }>("DELETE", `/admin/plaza/${post}`, { token: adminToken }),
    );
    assert.deepEqual(result, { deleted: 2 });
    assert.deepEqual(removedFromPlaza.sort(), [post, reply].sort(), "open Plaza screens are told to drop both");
    assert.equal((await lastAudit()).detail.replies, 1);
    const left = await data<AdminPlazaListResponse>("GET", "/admin/plaza", { token: viewerToken });
    assert.deepEqual(
      left.messages.map((m) => m.id),
      [other],
    );
    await noAudit(() => expectError(call("DELETE", `/admin/plaza/${post}`, { token: adminToken }), 404, "NOT_FOUND"));
  });

  // -- seasons ----------------------------------------------------------------------

  await t.test("season rollover: create closes the running one at the same instant; ids are unique", async () => {
    clock = new Date(NOW.getTime() + HOUR);
    const created = await audited("season.create", "S2", ownerWallet, () =>
      data<AdminSeasonRow>("POST", "/admin/seasons", { token: ownerToken, body: { id: "S2", name: "Season 2" } }),
    );
    assert.deepEqual(created, {
      id: "S2",
      name: "Season 2",
      startsAt: clock.toISOString(),
      endsAt: null,
      snapshotAt: null,
      bpIssued: 0,
    });
    assert.deepEqual((await lastAudit()).detail, { name: "Season 2", closed: ["S1"] });

    const { seasons } = await data<AdminSeasonListResponse>("GET", "/admin/seasons", { token: viewerToken });
    const s1 = seasons.find((s) => s.id === "S1")!;
    assert.equal(s1.endsAt, clock.toISOString());
    assert.equal(s1.snapshotAt, clock.toISOString());
    assert.equal(s1.bpIssued, 10 + 5 + 13 + 2, "positive deltas only");
    assert.deepEqual(
      seasons.map((s) => s.id),
      ["S2", "S1"],
    );

    const o = await data<AdminOverviewResponse>("GET", "/admin/overview", { token: viewerToken });
    assert.equal(o.seasonId, "S2");
    assert.equal(o.bpIssuedSeason, 0);

    await noAudit(async () => {
      await expectError(
        call("POST", "/admin/seasons", { token: ownerToken, body: { id: "S1", name: "again" } }),
        409,
        "INVALID_PAYLOAD",
      );
      await expectError(
        call("POST", "/admin/seasons", { token: ownerToken, body: { id: "bad id", name: "x" } }),
        400,
        "INVALID_PAYLOAD",
      );
    });

    // New season, fresh balances: the player row reads the S2 balance.
    const detail = await data<AdminPlayerDetailResponse>("GET", `/admin/players/${ids.d}`, { token: viewerToken });
    assert.equal(detail.player.seasonBalance, 0);
    assert.deepEqual(detail.ledger, []);
  });

  await t.test("season close: audited; with no running season points adjust is refused", async () => {
    const closed = await audited("season.close", "S2", ownerWallet, () =>
      data<AdminSeasonRow>("POST", "/admin/seasons/S2/close", { token: ownerToken }),
    );
    assert.equal(closed.endsAt, clock.toISOString());
    await noAudit(async () => {
      await expectError(call("POST", "/admin/seasons/S2/close", { token: ownerToken }), 409, "INVALID_PAYLOAD");
      await expectError(call("POST", "/admin/seasons/S404/close", { token: ownerToken }), 404, "NOT_FOUND");
      await expectError(
        call("POST", `/admin/players/${ids.d}/points`, { token: adminToken, body: { delta: 1, reason: "x" } }),
        409,
        "INVALID_PAYLOAD",
      );
    });
    assert.equal((await data<AdminOverviewResponse>("GET", "/admin/overview", { token: viewerToken })).seasonId, "");
    await data("POST", "/admin/seasons", { token: ownerToken, body: { id: "S3", name: "Season 3" } });
  });

  // -- announcement -------------------------------------------------------------------

  await t.test("announcement: set replaces the active one, clear removes it, the public route follows", async () => {
    const first = await audited("announcement.set", null, adminWallet, () =>
      data<AnnouncementView>("POST", "/admin/announcement", {
        token: adminToken,
        body: { textEn: "Season 3 is live", textKo: "시즌 3 시작" },
      }),
    );
    assert.equal((await lastAudit()).target, first.id);
    const second = await data<AnnouncementView>("POST", "/admin/announcement", {
      token: adminToken,
      body: { textEn: "Maintenance at 10:00 UTC", textKo: "점검 안내" },
    });
    const active = await pool.query(`SELECT id::text AS id FROM announcements WHERE active`);
    assert.deepEqual(active.rows, [{ id: second.id }], "only one active announcement");

    const res = await fetch(`${baseUrl}/announcement`);
    assert.equal(res.headers.get("cache-control"), "public, max-age=60");
    const body = (await res.json()) as Envelope<AnnouncementResponse>;
    assert.deepEqual(body, {
      ok: true,
      data: {
        announcement: {
          id: second.id,
          text: { en: "Maintenance at 10:00 UTC", ko: "점검 안내" },
          createdAt: clock.toISOString(),
        },
      },
    });

    await audited("announcement.clear", null, adminWallet, () =>
      data("DELETE", "/admin/announcement", { token: adminToken }),
    );
    const cleared = (await (await fetch(`${baseUrl}/announcement`)).json()) as Envelope<AnnouncementResponse>;
    assert.deepEqual(cleared, { ok: true, data: { announcement: null } });
    await expectError(
      call("POST", "/admin/announcement", { token: adminToken, body: { textEn: "only english" } }),
      400,
      "INVALID_PAYLOAD",
    );
  });

  // -- audit and admins -------------------------------------------------------------------

  await t.test("audit log: newest first, paged by id", async () => {
    const first = await data<AdminAuditListResponse>("GET", "/admin/audit", { token: viewerToken });
    assert.equal(first.entries[0]!.action, "announcement.clear");
    const ids = first.entries.map((e) => Number(e.id));
    assert.deepEqual(
      ids,
      [...ids].sort((a, b) => b - a),
    );
    const total = await auditCount();
    if (total > 50) {
      assert.notEqual(first.nextCursor, null);
      const next = await data<AdminAuditListResponse>("GET", `/admin/audit?cursor=${first.nextCursor}`, {
        token: viewerToken,
      });
      assert.equal(first.entries.length + next.entries.length, total);
    } else {
      assert.equal(first.entries.length, total);
      assert.equal(first.nextCursor, null);
    }
  });

  await t.test(
    "admins: env owner listed fromEnv and can't be removed; removing an admin ends their session",
    async () => {
      const { admins } = await data<AdminAdminListResponse>("GET", "/admin/admins", { token: viewerToken });
      // Env owners first; the rest by created_at, then wallet (both added at the pinned instant).
      const added = [
        [adminWallet, "admin", false],
        [viewerWallet, "viewer", false],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      assert.deepEqual(
        admins.map((a) => [a.wallet, a.role, a.fromEnv]),
        [[ownerWallet, "owner", true], ...added],
      );
      assert.ok(admins.slice(1).every((a) => a.addedBy === ownerWallet));

      await noAudit(async () => {
        await expectError(call("DELETE", `/admin/admins/${owner.address}`, { token: ownerToken }), 403, "FORBIDDEN");
        await expectError(call("DELETE", `/admin/admins/${stranger.address}`, { token: ownerToken }), 404, "NOT_FOUND");
      });
      await audited("admin.remove", viewerWallet, ownerWallet, () =>
        data("DELETE", `/admin/admins/${viewerAccount.address}`, { token: ownerToken }),
      );
      await expectError(call("GET", "/admin/me", { token: viewerToken }), 401, "UNAUTHORIZED");
      assert.equal((await pool.query(`SELECT 1 FROM admin_sessions WHERE wallet = $1`, [viewerWallet])).rowCount, 0);
    },
  );

  await t.test("live ops: quests and BP settings save, audit, and go live in the running server", async () => {
    const seeded = await data<AdminQuestListResponse>("GET", "/admin/quests", { token: adminToken });
    assert.deepEqual(
      seeded.quests.map((row) => row.quest),
      exampleQuests,
      "migration 004 seeds the code catalog",
    );

    const quest = { ...exampleQuests[0]!, id: "daily_invite_2", eventType: "friend_invited", target: 2 };
    await audited("quests.save", "daily_invite_2", adminWallet, () =>
      data("POST", "/admin/quests", { token: adminToken, body: { quest, active: true, sort: 99 } }),
    );
    assert.ok(
      getActiveQuests().some((q) => q.id === "daily_invite_2"),
      "the running catalog reloads",
    );
    await data("POST", "/admin/quests", { token: adminToken, body: { quest, active: false, sort: 99 } });
    assert.ok(!getActiveQuests().some((q) => q.id === "daily_invite_2"), "inactive quests leave the game");
    const publicQuests = (await (await fetch(`${baseUrl}/quests`)).json()) as Envelope<QuestDef[]>;
    assert.ok(publicQuests.ok && !publicQuests.data.some((q) => q.id === "daily_invite_2"));

    await expectError(
      call("POST", "/admin/quests", {
        token: adminToken,
        body: { quest: { ...quest, filter: { botLevel: 3 } }, active: true, sort: 99 },
      }),
      400,
      "INVALID_PAYLOAD",
    );
    await audited("quests.delete", "daily_invite_2", adminWallet, () =>
      data("DELETE", "/admin/quests/daily_invite_2", { token: adminToken }),
    );
    const afterDelete = await data<AdminQuestListResponse>("GET", "/admin/quests", { token: adminToken });
    assert.ok(!afterDelete.quests.some((row) => row.quest.id === "daily_invite_2"), "deleted quests leave the catalog");
    await noAudit(() =>
      expectError(call("DELETE", "/admin/quests/daily_invite_2", { token: adminToken }), 404, "NOT_FOUND"),
    );

    const points = { ...POINTS_CONFIG, matchPlayed: 3 };
    await expectError(call("POST", "/admin/settings/points", { token: adminToken, body: points }), 403, "FORBIDDEN");
    await audited("settings.points", "points", ownerWallet, () =>
      data("POST", "/admin/settings/points", { token: ownerToken, body: points }),
    );
    assert.equal(getPointsConfig().matchPlayed, 3);
    const settings = await data<AdminSettingsResponse>("GET", "/admin/settings", { token: adminToken });
    assert.deepEqual(settings.pointsOverridden, ["matchPlayed"]);
  });

  await t.test("skill presentation: save, go live, clear; points overview", async () => {
    const body = { name: "Lion's Roar", description: "x", image: "https://cdn.example/lion.png", featuredNumber: 7 };
    await audited("skills.meta", "6", adminWallet, () =>
      data("POST", "/admin/skills/6/meta", { token: adminToken, body }),
    );
    assert.equal(getSkillMeta(6)?.name, "Lion's Roar", "the running server picks it up");
    const list = await data<AdminSkillMetaListResponse>("GET", "/admin/skills/meta", { token: adminToken });
    assert.deepEqual(
      list.metas.map((m) => [m.skillId, m.featuredNumber]),
      [[6, 7]],
    );
    await expectError(
      call("POST", "/admin/skills/6/meta", { token: adminToken, body: { ...body, image: "http://insecure" } }),
      400,
      "INVALID_PAYLOAD",
    );
    await data("POST", "/admin/skills/6/meta", {
      token: adminToken,
      body: { name: null, description: null, image: null, featuredNumber: null },
    });
    assert.equal(getSkillMeta(6), undefined, "all-null clears the override");

    const points = await data<AdminPointsOverviewResponse>("GET", "/admin/points", { token: adminToken });
    assert.equal(points.seasonId.length > 0, true);
    assert.ok(Array.isArray(points.top) && Array.isArray(points.today));
  });

  await t.test("referrals: totals, top referrers and the latest referrals", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    for (const id of [a, b]) await pool.query(`INSERT INTO players (id, token_hash) VALUES ($1, $2)`, [id, id]);
    await pool.query(`UPDATE players SET referral_code = 'TESTCODE' WHERE id = $1`, [a]);
    await pool.query(`INSERT INTO referrals (referred_id, referrer_id, qualified_at) VALUES ($1, $2, now())`, [b, a]);
    const view = await data<AdminReferralsResponse>("GET", "/admin/referrals", { token: adminToken });
    assert.deepEqual(view.totals, { joined: 1, qualified: 1 });
    assert.deepEqual(
      view.top.map((row) => [row.id, row.code, row.joined, row.qualified]),
      [[a, "TESTCODE", 1, 1]],
    );
    assert.equal(view.recent[0]!.referred.id, b);
  });

  // -- moderation follow-through ------------------------------------------------------

  await t.test(
    "plaza: rows name the real author account, show report-hidden posts, and unhide clears reports",
    async () => {
      const troll = await insertPlayer({ nickname: "Dahye", wallet: `0x${"7".repeat(40)}`, createdAt: NOW });
      const victim = await insertPlayer({ nickname: "Jaehyun", createdAt: NOW });
      const post = randomUUID();
      await pool.query(
        `INSERT INTO plaza_messages (id, player_id, nickname, text, created_at, hidden_at)
       VALUES ($1, $2, 'Jaehyun', 'rude message', '2026-10-06T12:30:00Z', '2026-10-06T12:31:00Z')`,
        [post, troll],
      );
      for (const reporter of [victim, ids.a!, ids.d!]) {
        await pool.query(`INSERT INTO plaza_reports (message_id, reporter_id) VALUES ($1, $2)`, [post, reporter]);
      }
      const row = (await data<AdminPlazaListResponse>("GET", "/admin/plaza", { token: adminToken })).messages.find(
        (m) => m.id === post,
      )!;
      assert.equal(row.nickname, "Jaehyun", "the name the post was sent under");
      assert.deepEqual(
        [row.accountId, row.accountNickname, row.accountWallet, row.hidden, row.reports],
        [troll, "Dahye", `0x${"7".repeat(40)}`, true, 3],
      );

      const unhidden = await audited("plaza.unhide", post, adminWallet, () =>
        data<{ reportsCleared: number }>("POST", `/admin/plaza/${post}/unhide`, { token: adminToken }),
      );
      assert.deepEqual(unhidden, { reportsCleared: 3 });
      const after = (await data<AdminPlazaListResponse>("GET", "/admin/plaza", { token: adminToken })).messages.find(
        (m) => m.id === post,
      )!;
      assert.deepEqual([after.hidden, after.reports], [false, 0]);
      await expectError(call("POST", `/admin/plaza/${randomUUID()}/unhide`, { token: adminToken }), 404, "NOT_FOUND");

      await pool.query(`INSERT INTO plaza_reports (message_id, reporter_id) VALUES ($1, $2)`, [post, victim]);
      await data("DELETE", `/admin/plaza/${post}`, { token: adminToken });
      const orphans = await pool.query(`SELECT 1 FROM plaza_reports WHERE message_id = $1`, [post]);
      assert.equal(orphans.rowCount, 0, "a deleted post takes its reports along");
    },
  );

  await t.test(
    "rename pins the name for rooms, Plaza and clubs; the Daily board shows it; bans apply at once",
    async () => {
      const identity = createIdentityStore(pool);
      // Wallet-linked: only those are listed on the Daily board.
      const player = await insertPlayer({ nickname: "Soojin", wallet: `0x${"5".repeat(40)}`, createdAt: NOW });
      assert.equal(await identity.nicknameFor(player, "Soojin_ad"), "Soojin_ad", "the client's name before a rename");
      const daily = createLeaderboardStore(pool);
      await daily.submitScore("2026-10-06", {
        accountId: player,
        nickname: "Offensive",
        score: 600,
        callsToBingo: 20,
        board: [],
      });

      await data("POST", `/admin/players/${player}/rename`, { token: adminToken, body: { nickname: "Renamed" } });
      assert.equal(await identity.nicknameFor(player, "Soojin_ad"), "Renamed");
      assert.deepEqual(
        (await daily.getLeaderboard("2026-10-06")).map((e) => e.nickname),
        ["Renamed"],
      );

      assert.equal(await identity.isBanned(player), false, "a cached answer...");
      await data("POST", `/admin/players/${player}/ban`, { token: adminToken, body: { reason: "abuse" } });
      assert.equal(await identity.isBanned(player), true, "...that the ban replaces at once");
      assert.deepEqual(await daily.getLeaderboard("2026-10-06"), [], "a banned account leaves the Daily board");
      await data("POST", `/admin/players/${player}/unban`, { token: adminToken });
      assert.equal(await identity.isBanned(player), false);
    },
  );

  await t.test("points adjust past the int ceiling is 409; a search with NUL is 400", async () => {
    await pool.query(
      `INSERT INTO points_balances (account_id, season_id, balance)
       SELECT $1, id, 2147483000 FROM seasons WHERE ends_at IS NULL
       ON CONFLICT (account_id, season_id) DO UPDATE SET balance = EXCLUDED.balance`,
      [ids.g],
    );
    await noAudit(() =>
      expectError(
        call("POST", `/admin/players/${ids.g}/points`, { token: adminToken, body: { delta: 1_000_000, reason: "x" } }),
        409,
        "INVALID_PAYLOAD",
      ),
    );
    await expectError(call("GET", "/admin/players?q=a%00b", { token: adminToken }), 400, "INVALID_PAYLOAD");
  });

  await t.test("clubs: list, rename (its feed cards follow), delete (members and cards go), all audited", async () => {
    const [x, y] = [await insertPlayer({ createdAt: NOW }), await insertPlayer({ createdAt: NOW })];
    const clubId = randomUUID();
    const founded = new Date("2026-10-06T12:00:00Z");
    await pool.query(
      `INSERT INTO clubs (id, name, tag, owner_id, created_at) VALUES ($1, 'Rude Name', 'RUDE', $2, $3)`,
      [clubId, x, founded],
    );
    await pool.query(
      `INSERT INTO club_members (account_id, club_id, nickname) VALUES ($1, $3, 'Xan'), ($2, $3, 'Yu')`,
      [x, y, clubId],
    );
    const card = randomUUID();
    await pool.query(
      `INSERT INTO activity_events (id, account_id, nickname, data, created_at) VALUES ($1, $2, 'Yu', $3, $4)`,
      [card, y, { kind: "club_joined", club: "Rude Name", tag: "RUDE" }, new Date(founded.getTime() + 1000)],
    );

    const list = await data<AdminClubListResponse>("GET", "/admin/clubs", { token: adminToken });
    const listed = list.clubs.find((c) => c.id === clubId)!;
    assert.deepEqual(
      [listed.name, listed.tag, listed.members, listed.ownerId, listed.ownerNickname],
      ["Rude Name", "RUDE", 2, x, "Xan"],
    );

    const renamed = await audited("club.rename", clubId, adminWallet, () =>
      data<AdminClubRow>("POST", `/admin/clubs/${clubId}/rename`, {
        token: adminToken,
        body: { name: "Kind Name", tag: "kind" },
      }),
    );
    assert.deepEqual([renamed.name, renamed.tag], ["Kind Name", "KIND"]);
    const cardData = await pool.query(`SELECT data FROM activity_events WHERE id = $1`, [card]);
    assert.deepEqual(cardData.rows[0].data, { kind: "club_joined", club: "Kind Name", tag: "KIND" });
    await expectError(
      call("POST", `/admin/clubs/${clubId}/rename`, { token: adminToken, body: { name: "shit squad", tag: "OK" } }),
      400,
      "INVALID_CLUB_NAME",
    );

    const deleted = await audited("club.delete", clubId, adminWallet, () =>
      data<{ members: number }>("DELETE", `/admin/clubs/${clubId}`, { token: adminToken }),
    );
    assert.deepEqual(deleted, { members: 2 });
    assert.equal((await pool.query(`SELECT 1 FROM club_members WHERE club_id = $1`, [clubId])).rowCount, 0);
    assert.equal((await pool.query(`SELECT 1 FROM activity_events WHERE id = $1`, [card])).rowCount, 0);
    await expectError(call("DELETE", `/admin/clubs/${clubId}`, { token: adminToken }), 404, "NOT_FOUND");
  });

  await t.test("skill meta is only saved for a token id the catalog knows", async () => {
    const body = { name: "Ghost token", description: null, image: null, featuredNumber: 5 };
    await noAudit(() =>
      expectError(call("POST", "/admin/skills/999/meta", { token: adminToken, body }), 404, "NOT_FOUND"),
    );
  });

  await t.test("wrong methods are 405 with Allow; HEAD reads like GET", async () => {
    const res = await call("PUT", "/admin/players", { token: adminToken });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
    const head = await fetch(`${baseUrl}/admin/me`, {
      method: "HEAD",
      headers: { origin: ADMIN_ORIGIN, authorization: `Bearer ${adminToken}` },
    });
    assert.equal(head.status, 200);
  });

  await t.test(
    "nonce: a flood from one client is rate limited and never evicts a staff wallet's challenge",
    async () => {
      const nonce = (address: string, client: string) =>
        fetch(`${baseUrl}/admin/auth/nonce`, {
          method: "POST",
          headers: { origin: ADMIN_ORIGIN, "content-type": "application/json", "x-forwarded-for": client },
          body: JSON.stringify({ address }),
        });
      const { data: pending } = (await (await nonce(owner.address, "198.51.100.1")).json()) as {
        data: { message: string };
      };
      const statuses: number[] = [];
      for (let i = 0; i < 25; i++)
        statuses.push((await nonce(privateKeyToAccount(generatePrivateKey()).address, "203.0.113.7")).status);
      assert.equal(statuses.filter((s) => s === 429).length, 5, "20 a minute per client");
      // BIN-95: IPv6 counts by /64, so rotating addresses inside one is the same client.
      const v6: number[] = [];
      for (let i = 1; i <= 25; i++)
        v6.push((await nonce(privateKeyToAccount(generatePrivateKey()).address, `2001:db8:7:8::${i}`)).status);
      assert.equal(v6.filter((s) => s === 429).length, 5, "20 a minute per IPv6 /64");
      const signature = await owner.signMessage({ message: pending.message });
      const session = await data<AdminSessionResponse>("POST", "/admin/auth/login", {
        body: { message: pending.message, signature },
      });
      assert.equal(session.wallet, ownerWallet);
    },
  );

  await t.test("a client hanging up mid-body is not logged as an unhandled error", async () => {
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      const { hostname, port } = new URL(baseUrl);
      const socket = connect(Number(port), hostname);
      await once(socket, "connect");
      socket.write(
        `POST /admin/auth/nonce HTTP/1.1\r\nHost: x\r\nOrigin: ${ADMIN_ORIGIN}\r\nX-Forwarded-For: 192.0.2.5\r\n` +
          `Content-Type: application/json\r\nContent-Length: 200\r\n\r\n{"address":`,
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      socket.destroy();
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      console.error = original;
    }
    assert.deepEqual(logged, []);
  });

  await t.test("sign-out revokes the session token at once", async () => {
    const session = await login(adminAccount);
    await audited("auth.logout", adminWallet, adminWallet, () =>
      data("POST", "/admin/auth/logout", { token: session.token }),
    );
    await expectError(call("GET", "/admin/me", { token: session.token }), 401, "UNAUTHORIZED");
    await data("GET", "/admin/me", { token: adminToken });
  });

  await t.test("a session ends 12h after sign-in", async () => {
    const session = await login(adminAccount);
    clock = new Date(clock.getTime() + 12 * HOUR - 1);
    await data("GET", "/admin/me", { token: session.token });
    clock = new Date(clock.getTime() + 1);
    await expectError(call("GET", "/admin/me", { token: session.token }), 401, "UNAUTHORIZED");
  });
});
