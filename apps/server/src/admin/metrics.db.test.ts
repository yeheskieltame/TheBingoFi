/**
 * Opt-in Metrics tests against a REAL Postgres, over HTTP: every per-day
 * number, the window totals, D1/D7 retention, and the exclusion list (add,
 * import, remove, role gates, audit) applied to all of them, the on-chain
 * section included (over a scripted chain scan: no RPC).
 *
 * SKIPPED BY DEFAULT. Needs RUN_DB_TESTS=1 and DATABASE_URL pointing at a
 * scratch database; everything runs in its own `metrics_test` schema
 * (dropped and recreated):
 *
 *   RUN_DB_TESTS=1 DATABASE_URL=postgres://postgres:t@localhost:5432/postgres \
 *     node --test src/admin/metrics.db.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type {
  AdminExclusionAddResponse,
  AdminExclusionListResponse,
  AdminMetricsDay,
  AdminMetricsResponse,
  AdminOnchainDay,
  AdminSessionResponse,
} from "@thebingofi/protocol";

import { createHttpHandler } from "../api/http.ts";
import { createLeaderboardStore } from "../api/dailyLeaderboard.ts";
import type { ActivityEvent, ActivityRead, ActivityScan, ActivityScanner } from "../chain/activity.ts";
import { migrate } from "../db/migrate.ts";
import { createIdentityStore } from "../identity/identity.ts";
import type { SignatureVerifier } from "../identity/siwe.ts";

const DATABASE_URL = process.env.DATABASE_URL;
const RUN = process.env.RUN_DB_TESTS === "1" && !!DATABASE_URL;
const skip = RUN ? false : "set RUN_DB_TESTS=1 and DATABASE_URL to a scratch Postgres database to run these";

const SCHEMA = "metrics_test";
const ADMIN_ORIGIN = "https://admin.thebingofi.xyz";
/** A Friday: the 7-day window is 2026-10-10 .. 2026-10-16. */
const NOW = new Date("2026-10-16T12:00:00.000Z");

type Envelope<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

const eoaVerifier: SignatureVerifier = {
  verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
};

const wallet = (c: string): string => `0x${c.repeat(40)}`;

/** The chain scan, scripted: what read() answers is whatever the test last set. */
const DEPLOYER = wallet("9");
const chain = {
  current: { scan: null, error: "GIWA Sepolia RPC: not scanned yet" } as ActivityRead,
};
const scanner: ActivityScanner = {
  chainId: 91342,
  contracts: [
    {
      name: "Marketplace",
      address: "0x53926A22912Afa178b7D6BfC2181D9FE2616aC82",
      deployBlock: 1_000,
      userEvents: ["Purchased"],
    },
  ],
  listedExcluded: [{ address: DEPLOYER, sources: ["Deployer"] }],
  read: async () => chain.current,
};

/** A completed scan: one event per [time, kind, wallet, tx, wei]; each in its own block. */
function scanOf(rows: readonly [string, ActivityEvent["kind"], string, string, bigint?][]): ActivityScan {
  const blockTimes = new Map<number, number>();
  const events = rows.map(([at, kind, who, tx, wei], i): ActivityEvent => {
    blockTimes.set(1_000 + i, Date.parse(at) / 1000);
    return { kind, block: 1_000 + i, txHash: `0x${tx}`, wallet: who, wei: wei ?? 0n };
  });
  return {
    events,
    blockTimes,
    scannedToBlock: 2_000,
    scannedToTime: Date.parse("2026-10-16T11:55:00Z") / 1000,
    // The scan read one more default from the contracts: an owner.
    defaultExcluded: [
      { address: DEPLOYER, sources: ["Deployer", "Marketplace owner()"] },
      { address: wallet("d"), sources: ["SkillCollection owner()"] },
    ],
    completedAt: 0,
  };
}

test("metrics.db.test.ts", { skip }, async (t) => {
  const pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${SCHEMA}` });
  await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await pool.query(`CREATE SCHEMA ${SCHEMA}`);
  await migrate(pool);

  const owner = privateKeyToAccount(generatePrivateKey());
  const adminAccount = privateKeyToAccount(generatePrivateKey());
  const viewerAccount = privateKeyToAccount(generatePrivateKey());

  const server = createServer(
    createHttpHandler({
      identityStore: createIdentityStore(undefined),
      leaderboardStore: createLeaderboardStore(undefined),
      dailySalt: "metrics-db-test",
      allowedOrigins: [ADMIN_ORIGIN],
      admin: { pool, signatureVerifier: eoaVerifier, adminWallets: owner.address, now: () => NOW, onchain: scanner },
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
    opts: { token?: string; body?: unknown } = {},
  ): Promise<{ status: number; body: Envelope<T> }> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        origin: ADMIN_ORIGIN,
        ...(opts.token === undefined ? {} : { authorization: `Bearer ${opts.token}` }),
        ...(opts.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: (await res.json()) as Envelope<T> };
  }

  async function data<T>(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<T> {
    const res = await call<T>(method, path, opts);
    assert.equal(res.body.ok, true, `${method} ${path}: ${JSON.stringify(res.body)}`);
    return (res.body as { data: T }).data;
  }

  async function expectError(res: Promise<{ status: number; body: Envelope<unknown> }>, status: number, code: string) {
    const { status: actual, body } = await res;
    assert.equal(actual, status, JSON.stringify(body));
    assert.equal(body.ok, false);
    if (!body.ok) assert.equal(body.code, code);
  }

  async function login(account: PrivateKeyAccount): Promise<string> {
    const { message } = await data<{ message: string }>("POST", "/admin/auth/nonce", {
      body: { address: account.address },
    });
    const signature = await account.signMessage({ message });
    return (await data<AdminSessionResponse>("POST", "/admin/auth/login", { body: { message, signature } })).token;
  }

  async function auditRows(action: string): Promise<{ target: string | null; detail: Record<string, unknown> }[]> {
    const { rows } = await pool.query(`SELECT target, detail FROM admin_audit WHERE action = $1 ORDER BY id`, [action]);
    return rows;
  }

  // -- fixtures -------------------------------------------------------------------

  async function player(p: { nickname: string; wallet?: string; createdAt: string }): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO players (id, token_hash, nickname, wallet, created_at, last_seen_at) VALUES ($1, $2, $3, $4, $5, $5)`,
      [id, `hash-${id}`, p.nickname, p.wallet ?? null, p.createdAt],
    );
    return id;
  }

  async function match(endedAt: string, accounts: readonly string[], botLevel: number | null = null): Promise<void> {
    const id = randomUUID();
    const ended = new Date(endedAt);
    await pool.query(
      `INSERT INTO match_results (id, room_code, mode, bot_level, calls, end_reason, started_at, ended_at)
       VALUES ($1, 'ROOMCODE', 'casual', $2, 14, 'bingo', $3, $4)`,
      [id, botLevel, new Date(ended.getTime() - 90_000), ended],
    );
    for (const [i, account] of accounts.entries()) {
      await pool.query(
        `INSERT INTO match_participants (match_id, account_id, won, forfeited) VALUES ($1, $2, $3, false)`,
        [id, account, i === 0],
      );
    }
  }

  async function daily(accountId: string, date: string): Promise<void> {
    await pool.query(
      `INSERT INTO daily_scores (date, player_id, nickname, score, calls_to_bingo, submitted_at)
       VALUES ($1, $2, 'n', 100, 12, $3)`,
      [date, accountId, `${date}T09:00:00Z`],
    );
  }

  async function post(createdAt: string, playerId: string | null, opts: { replyTo?: string; hidden?: boolean } = {}) {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO plaza_messages (id, player_id, nickname, text, reply_to, created_at, hidden_at)
       VALUES ($1, $2, 'n', 'hello', $3, $4, $5)`,
      [id, playerId, opts.replyTo ?? null, createdAt, opts.hidden ? createdAt : null],
    );
    return id;
  }

  async function club(tag: string, members: readonly { id: string; joinedAt: string }[]): Promise<void> {
    const id = randomUUID();
    await pool.query(`INSERT INTO clubs (id, name, tag, owner_id) VALUES ($1, $2, $3, $4)`, [
      id,
      `Club ${tag}`,
      tag,
      members[0]!.id,
    ]);
    for (const m of members) {
      await pool.query(`INSERT INTO club_members (account_id, club_id, nickname, joined_at) VALUES ($1, $2, 'n', $3)`, [
        m.id,
        id,
        m.joinedAt,
      ]);
    }
  }

  async function referral(referred: string, referrer: string, createdAt: string, qualifiedAt: string | null) {
    await pool.query(
      `INSERT INTO referrals (referred_id, referrer_id, created_at, qualified_at) VALUES ($1, $2, $3, $4)`,
      [referred, referrer, createdAt, qualifiedAt],
    );
  }

  const day = (m: AdminMetricsResponse, d: string): AdminMetricsDay => {
    const row = m.rows.find((r) => r.day === d);
    assert.ok(row, `no row for ${d}`);
    return row;
  };

  // Real players.
  const A = await player({ nickname: "A", wallet: wallet("a"), createdAt: "2026-10-08T10:00:00Z" });
  const B = await player({ nickname: "B", createdAt: "2026-10-08T23:30:00Z" });
  const C = await player({ nickname: "C", wallet: wallet("c"), createdAt: "2026-10-14T09:00:00Z" });
  const D = await player({ nickname: "D", createdAt: "2026-10-15T08:00:00Z" });
  const E = await player({ nickname: "E", wallet: wallet("e"), createdAt: "2026-10-16T01:00:00Z" });
  const F = await player({ nickname: "F", wallet: wallet("f"), createdAt: "2026-09-01T00:00:00Z" });
  // To exclude: two seeded roster accounts (by wallet, by account id) and a team wallet.
  const S1 = await player({ nickname: "Seed 1", wallet: wallet("b"), createdAt: "2026-10-14T12:00:00Z" });
  const S2 = await player({ nickname: "Seed 2", createdAt: "2026-10-15T12:00:00Z" });
  const T = await player({ nickname: "Team", wallet: wallet("7"), createdAt: "2026-10-10T12:00:00Z" });

  await match("2026-10-09T12:00:00Z", [A], 2); // before the window: A's D1
  await match("2026-10-12T12:00:00Z", [F], 3);
  await match("2026-10-13T12:00:00Z", [S1, S2]); // seeded only: never counts once excluded
  await match("2026-10-15T12:00:00Z", [C, S2]); // a real player in it: counts
  await match("2026-10-15T13:00:00Z", [S1], 1);
  await match("2026-10-16T10:00:00Z", [E, F]);

  await daily(A, "2026-10-15");
  await daily(B, "2026-10-12");
  await daily(D, "2026-10-16");
  await daily(S1, "2026-10-16");
  await daily(randomUUID(), "2026-10-16"); // a pre-002 anonymous row: no account, never counted

  const top = await post("2026-10-15T08:00:00Z", A);
  await post("2026-10-15T09:00:00Z", null, { replyTo: top }); // a guest's reply
  await post("2026-10-15T10:00:00Z", S1);
  await post("2026-10-16T08:00:00Z", C, { hidden: true });
  await post("2026-10-09T08:00:00Z", A); // before the window

  await club("KAY", [
    { id: A, joinedAt: "2026-10-01T00:00:00Z" },
    { id: S1, joinedAt: "2026-10-14T13:00:00Z" },
  ]);
  await club("ELL", [{ id: S2, joinedAt: "2026-10-15T12:30:00Z" }]);
  await club("EMM", [{ id: F, joinedAt: "2026-10-13T00:00:00Z" }]);

  await referral(D, A, "2026-10-15T08:05:00Z", "2026-10-16T09:00:00Z");
  await referral(T, A, "2026-10-10T12:05:00Z", null);

  const ownerToken = await login(owner);
  await data("POST", "/admin/admins", { token: ownerToken, body: { wallet: adminAccount.address, role: "admin" } });
  await data("POST", "/admin/admins", { token: ownerToken, body: { wallet: viewerAccount.address, role: "viewer" } });
  const adminToken = await login(adminAccount);
  const viewerToken = await login(viewerAccount);

  await t.test("role gates: every role reads, only admin and owner edit the exclusion list", async () => {
    await expectError(call("GET", "/admin/metrics"), 401, "UNAUTHORIZED");
    await data("GET", "/admin/metrics", { token: viewerToken });
    await data("GET", "/admin/metrics/exclusions", { token: viewerToken });
    await expectError(
      call("POST", "/admin/metrics/exclusions", {
        token: viewerToken,
        body: { entries: [{ wallet: wallet("9"), label: "x" }] },
      }),
      403,
      "FORBIDDEN",
    );
    await expectError(call("DELETE", "/admin/metrics/exclusions/1", { token: viewerToken }), 403, "FORBIDDEN");
    await expectError(call("GET", "/admin/metrics?days=2", { token: viewerToken }), 400, "INVALID_PAYLOAD");
    assert.equal((await auditRows("exclusion.add")).length, 0);
  });

  await t.test("before exclusions every account counts", async () => {
    const m = await data<AdminMetricsResponse>("GET", "/admin/metrics", { token: viewerToken });
    assert.deepEqual([m.days, m.from, m.to, m.rows.length], [7, "2026-10-10", "2026-10-16", 7]);
    assert.deepEqual(
      m.rows.map((r) => r.day),
      ["2026-10-16", "2026-10-15", "2026-10-14", "2026-10-13", "2026-10-12", "2026-10-11", "2026-10-10"],
    );
    assert.equal(m.totals.newPlayers, 6);
    assert.equal(m.totals.activePlayers, 8);
    assert.deepEqual([m.totals.matchesVsBot, m.totals.matchesHuman], [2, 3]);
    assert.equal(m.totals.dailyPlays, 4);
    assert.equal(m.totals.plazaPosts, 4);
    assert.equal(m.totals.referralsJoined, 2);
    assert.equal(m.totals.activeClubs, 3);
    assert.deepEqual(m.excluded, { accounts: 0, entries: 0 });
    assert.deepEqual(m.overall, { accounts: 9, walletLinked: 6, referralsJoined: 2, referralsQualified: 1 });
  });

  await t.test("exclusions: wallets and account ids added in one import, audited once", async () => {
    const added = await data<AdminExclusionAddResponse>("POST", "/admin/metrics/exclusions", {
      token: adminToken,
      body: {
        entries: [
          { wallet: `0x${"B".repeat(40)}`, label: "BIN-10 seed roster · Seed 1" },
          // Both keys of one roster member: the wallet isn't linked to anyone here yet.
          { wallet: wallet("2"), accountId: S2.toUpperCase(), label: "BIN-10 seed roster · Seed 2" },
          { wallet: wallet("7"), label: "Team · ops wallet" },
          { wallet: wallet("b"), label: "duplicate in the same import" },
        ],
      },
    });
    assert.deepEqual(added, { added: 4, skipped: 0 });
    const again = await data<AdminExclusionAddResponse>("POST", "/admin/metrics/exclusions", {
      token: adminToken,
      body: {
        entries: [
          { accountId: S2, label: "again" },
          { wallet: wallet("7"), label: "again" },
        ],
      },
    });
    assert.deepEqual(again, { added: 0, skipped: 2 });

    const audits = await auditRows("exclusion.add");
    assert.equal(audits.length, 2, "one audit row per write");
    assert.equal(audits[0]!.target, null);
    assert.deepEqual(audits[0]!.detail.added, 4);

    const { exclusions } = await data<AdminExclusionListResponse>("GET", "/admin/metrics/exclusions", {
      token: viewerToken,
    });
    assert.deepEqual(
      exclusions.map((e) => [e.wallet, e.accountId, e.label, e.account?.id ?? null]),
      [
        [wallet("7"), null, "Team · ops wallet", T],
        [null, S2, "BIN-10 seed roster · Seed 2", S2],
        [wallet("2"), null, "BIN-10 seed roster · Seed 2", null],
        [wallet("b"), null, "BIN-10 seed roster · Seed 1", S1],
      ],
    );
    assert.equal(exclusions[3]!.addedBy, adminAccount.address.toLowerCase());
    assert.equal(exclusions[3]!.account?.nickname, "Seed 1");
  });

  await t.test("7 days: per-day numbers with the exclusion list applied", async () => {
    const m = await data<AdminMetricsResponse>("GET", "/admin/metrics?days=7", { token: viewerToken });
    assert.deepEqual(m.excluded, { accounts: 3, entries: 4 });

    assert.deepEqual(day(m, "2026-10-16"), {
      day: "2026-10-16",
      newPlayers: 1,
      newWalletLinked: 1,
      activePlayers: 3,
      d1: null,
      d7: null,
      matchesVsBot: 0,
      matchesHuman: 1,
      dailyPlays: 1,
      activeClubs: 1,
      plazaPosts: 1,
      plazaReplies: 0,
      referralsJoined: 0,
      referralsQualified: 1,
    });
    assert.deepEqual(day(m, "2026-10-15"), {
      day: "2026-10-15",
      newPlayers: 1,
      newWalletLinked: 0,
      activePlayers: 2,
      d1: null,
      d7: null,
      matchesVsBot: 0,
      matchesHuman: 1,
      dailyPlays: 1,
      activeClubs: 1,
      plazaPosts: 2,
      plazaReplies: 1,
      referralsJoined: 1,
      referralsQualified: 0,
    });
    // C signed up on the 14th and played on the 15th; the 15th has ended, so D1 is known.
    assert.deepEqual(day(m, "2026-10-14").d1, { cohort: 1, retained: 1 });
    assert.equal(day(m, "2026-10-14").d7, null);
    assert.equal(day(m, "2026-10-14").newPlayers, 1);
    // The seeded-only match is gone; F played before joining club EMM, so no club was active.
    assert.deepEqual([day(m, "2026-10-13").activePlayers, day(m, "2026-10-13").matchesHuman], [0, 0]);
    assert.deepEqual(
      [day(m, "2026-10-12").activePlayers, day(m, "2026-10-12").matchesVsBot, day(m, "2026-10-12").activeClubs],
      [2, 1, 0],
    );
    assert.deepEqual([day(m, "2026-10-10").newPlayers, day(m, "2026-10-10").referralsJoined], [0, 0]);
    assert.deepEqual(day(m, "2026-10-10").d1, { cohort: 0, retained: 0 });

    assert.deepEqual(m.totals, {
      newPlayers: 3,
      newWalletLinked: 2,
      activePlayers: 6,
      matchesVsBot: 1,
      matchesHuman: 2,
      dailyPlays: 3,
      activeClubs: 2,
      plazaPosts: 3,
      plazaReplies: 1,
      referralsJoined: 1,
      referralsQualified: 1,
    });
    // D1: sign-ups Oct 8-14 (A, B, C; A and C came back). D7: Oct 2-8 (A, B; A came back on the 15th).
    assert.deepEqual(m.retention, {
      d1: { fromDay: "2026-10-08", toDay: "2026-10-14", cohort: 3, retained: 2 },
      d7: { fromDay: "2026-10-02", toDay: "2026-10-08", cohort: 2, retained: 1 },
    });
    assert.deepEqual(m.overall, { accounts: 6, walletLinked: 4, referralsJoined: 1, referralsQualified: 1 });
  });

  await t.test("on-chain: the exclusion list's wallets and the defaults leave every number", async () => {
    // Seed 2 is listed by account id; the wallet it links now is excluded with it.
    await pool.query(`UPDATE players SET wallet = $2 WHERE id = $1`, [S2, wallet("5")]);
    chain.current = {
      scan: scanOf([
        ["2026-10-01T10:00:00Z", "purchase", wallet("6"), "08", 500n], // before the window: all time only
        ["2026-10-12T09:00:00Z", "purchase", wallet("6"), "07", 2_000n], // a wallet no account has: counts
        ["2026-10-14T09:00:00Z", "voucher", wallet("d"), "06"], // the owner read during the scan
        ["2026-10-15T09:00:00Z", "purchase", wallet("a"), "01", 1_000n], // A: counts
        ["2026-10-15T10:00:00Z", "purchase", wallet("b"), "02", 9_000n], // Seed 1, listed by wallet
        ["2026-10-16T09:00:00Z", "approval", wallet("5"), "03"], // Seed 2's wallet, listed by account id
        ["2026-10-16T09:30:00Z", "transfer", wallet("2"), "04"], // a listed wallet nobody linked
        ["2026-10-16T10:00:00Z", "purchase", DEPLOYER, "05", 7_000n], // the deployer
      ]),
      error: null,
    };
    const m = await data<AdminMetricsResponse>("GET", "/admin/metrics?days=7", { token: viewerToken });
    assert.ok(m.onchain?.scan);
    const { scan } = m.onchain;
    assert.equal(m.onchain.error, null);
    assert.equal(m.onchain.chainId, 91342);
    assert.equal(m.onchain.contracts[0]!.address, "0x53926a22912afa178b7d6bfc2181d9fe2616ac82");
    assert.deepEqual(
      m.onchain.defaultExcluded.map((e) => e.address),
      [DEPLOYER, wallet("d")],
    );
    assert.deepEqual([scan.scannedToBlock, scan.asOf], [2_000, "2026-10-16T11:55:00.000Z"]);
    assert.equal(scan.listExcludedWallets, 4, "wallet keys 7, 2, b and Seed 2's linked wallet");
    assert.deepEqual(
      scan.rows.map((r) => r.day),
      m.rows.map((r) => r.day),
      "the same days as the off-chain rows",
    );
    const onchainDay = (d: string): AdminOnchainDay => scan.rows.find((r) => r.day === d)!;
    assert.deepEqual(onchainDay("2026-10-15"), {
      day: "2026-10-15",
      wallets: 1,
      transactions: 1,
      purchases: 1,
      volumeWei: "1000",
    });
    assert.deepEqual(onchainDay("2026-10-16"), {
      day: "2026-10-16",
      wallets: 0,
      transactions: 0,
      purchases: 0,
      volumeWei: "0",
    });
    assert.equal(onchainDay("2026-10-14").transactions, 0);
    assert.deepEqual(scan.totals, { wallets: 2, transactions: 2, purchases: 2, volumeWei: "3000" });
    assert.deepEqual(scan.overall, { wallets: 2, transactions: 3, purchases: 3, volumeWei: "3500" });
    await pool.query(`UPDATE players SET wallet = NULL WHERE id = $1`, [S2]);
  });

  await t.test("on-chain: an RPC outage leaves the off-chain numbers whole", async () => {
    const lastScan = chain.current.scan;
    chain.current = { scan: null, error: "GIWA Sepolia RPC: HTTP request failed." };
    const down = await data<AdminMetricsResponse>("GET", "/admin/metrics?days=7", { token: viewerToken });
    assert.equal(down.totals.newPlayers, 3, "the same off-chain numbers as before");
    assert.deepEqual(down.retention.d1, { fromDay: "2026-10-08", toDay: "2026-10-14", cohort: 3, retained: 2 });
    assert.deepEqual(down.onchain, {
      chainId: 91342,
      contracts: [
        {
          name: "Marketplace",
          address: "0x53926a22912afa178b7d6bfc2181d9fe2616ac82",
          deployBlock: 1_000,
          userEvents: ["Purchased"],
        },
      ],
      defaultExcluded: [{ address: DEPLOYER, sources: ["Deployer"] }],
      scan: null,
      error: "GIWA Sepolia RPC: HTTP request failed.",
    });

    // A failed refresh after a completed scan: the last numbers, with the error.
    chain.current = { scan: lastScan, error: "GIWA Sepolia RPC: HTTP request failed." };
    const stale = await data<AdminMetricsResponse>("GET", "/admin/metrics?days=7", { token: viewerToken });
    assert.equal(stale.onchain?.error, "GIWA Sepolia RPC: HTTP request failed.");
    assert.equal(stale.onchain?.scan?.totals.transactions, 3, "Seed 2's wallet is unlinked again, so it counts");
  });

  await t.test("30 days shows D7 per sign-up day; 1 day is today only", async () => {
    const month = await data<AdminMetricsResponse>("GET", "/admin/metrics?days=30", { token: viewerToken });
    assert.deepEqual([month.rows.length, month.from], [30, "2026-09-17"]);
    assert.deepEqual(day(month, "2026-10-08").d1, { cohort: 2, retained: 1 });
    assert.deepEqual(day(month, "2026-10-08").d7, { cohort: 2, retained: 1 });
    assert.equal(day(month, "2026-10-09").d7, null, "Oct 16 is still running");
    assert.deepEqual(day(month, "2026-10-09").d1, { cohort: 0, retained: 0 });
    assert.equal(month.totals.newPlayers, 5);
    assert.equal(month.totals.activePlayers, 6);
    assert.equal(month.totals.plazaPosts, 4);
    assert.deepEqual(month.retention.d1, { fromDay: "2026-09-15", toDay: "2026-10-14", cohort: 3, retained: 2 });

    const today = await data<AdminMetricsResponse>("GET", "/admin/metrics?days=1", { token: viewerToken });
    assert.deepEqual([today.rows.length, today.from, today.to], [1, "2026-10-16", "2026-10-16"]);
    assert.equal(today.totals.newPlayers, 1);
    assert.equal(today.totals.activePlayers, 3);
    assert.deepEqual(today.retention.d1, { fromDay: "2026-10-14", toDay: "2026-10-14", cohort: 1, retained: 1 });
  });

  await t.test("exclusions: bad input is 400 with no audit row; a 500-entry import fits", async () => {
    const before = (await auditRows("exclusion.add")).length;
    const bad = async (body: unknown) =>
      expectError(call("POST", "/admin/metrics/exclusions", { token: adminToken, body }), 400, "INVALID_PAYLOAD");
    await bad({ entries: [] });
    await bad({ entries: [{ label: "no key" }] });
    await bad({ entries: [{ wallet: "0x12", label: "short" }] });
    await bad({ entries: [{ accountId: "nope", label: "x" }] });
    await bad({ entries: [{ wallet: wallet("9"), label: "" }] });
    await bad({ entries: [{ wallet: wallet("9"), label: "x".repeat(65) }] });
    await bad({ entries: Array.from({ length: 501 }, (_, i) => ({ wallet: wallet("9"), label: `n${i}` })) });
    assert.equal((await auditRows("exclusion.add")).length, before);

    const roster = Array.from({ length: 500 }, () => ({
      wallet: privateKeyToAccount(generatePrivateKey()).address,
      label: "BIN-10 seed roster · bulk member",
    }));
    const added = await data<AdminExclusionAddResponse>("POST", "/admin/metrics/exclusions", {
      token: ownerToken,
      body: { entries: roster },
    });
    assert.deepEqual(added, { added: 500, skipped: 0 });
    await pool.query(`DELETE FROM metrics_exclusions WHERE label = 'BIN-10 seed roster · bulk member'`);
  });

  await t.test("removing a key counts that account again; an unknown id is 404", async () => {
    const { exclusions } = await data<AdminExclusionListResponse>("GET", "/admin/metrics/exclusions", {
      token: adminToken,
    });
    const team = exclusions.find((e) => e.wallet === wallet("7"))!;
    assert.equal(await data("DELETE", `/admin/metrics/exclusions/${team.id}`, { token: adminToken }), null);
    const audit = (await auditRows("exclusion.remove")).at(-1)!;
    assert.equal(audit.target, team.id);
    assert.deepEqual(audit.detail, { wallet: wallet("7"), accountId: null, label: "Team · ops wallet" });

    const m = await data<AdminMetricsResponse>("GET", "/admin/metrics", { token: viewerToken });
    assert.deepEqual(m.excluded, { accounts: 2, entries: 3 });
    assert.equal(day(m, "2026-10-10").newPlayers, 1, "the team account counts again");
    assert.equal(day(m, "2026-10-10").referralsJoined, 1);

    await expectError(call("DELETE", `/admin/metrics/exclusions/${team.id}`, { token: adminToken }), 404, "NOT_FOUND");
    await expectError(call("DELETE", "/admin/metrics/exclusions/abc", { token: adminToken }), 400, "INVALID_PAYLOAD");
  });
});
