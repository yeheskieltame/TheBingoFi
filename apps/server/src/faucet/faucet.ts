/**
 * In-app test-ETH faucet: GET /faucet/me says whether the account can claim,
 * POST /faucet/claim sends `amountWei` of GIWA Sepolia ETH from the server's
 * faucet wallet (FAUCET_PRIVATE_KEY) to the account's linked wallet. Testnet
 * ETH has no money value; this only saves a new player the trip to an
 * external faucet before their first purchase.
 *
 * Abuse limits: a linked (SIWE-verified) wallet, one finished match, one
 * claim per account AND per wallet per cooldown, a rolling 24h claim budget
 * for the whole server, and no drip to a wallet that already holds
 * `maxBalanceWei`. The checks run in protocol/faucet.ts's FaucetStatus order,
 * database first, RPC last.
 *
 * Claims run one at a time (a single promise chain), so a double click can't
 * pass the cooldown check twice and the faucet wallet's nonces never race.
 * // ponytail: per-process queue; fine while the server is one process, move to a DB lock if it scales out.
 */
import type { Pool } from "pg";
import { createWalletClient, http, parseEther, publicActions, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import type { FaucetClaimResponse, FaucetStatus, FaucetView } from "@thebingofi/protocol";

import { getProgression } from "../api/progressionStore.ts";
import { giwaSepolia, loadChainConfig } from "../chain/config.ts";
import { pool as defaultPool } from "../db/pool.ts";
import { serverError } from "../errors.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FaucetConfig {
  readonly amountWei: bigint;
  /** A wallet holding this much or more is "funded" and gets nothing. */
  readonly maxBalanceWei: bigint;
  readonly cooldownMs: number;
  /** Claims the whole server sends per rolling 24h. */
  readonly dailyLimit: number;
}

/** The faucet wallet's view of the chain. */
export interface FaucetChain {
  readonly address: string;
  balanceOf(address: string): Promise<bigint>;
  /** Sends `wei` to `to`; resolves with the tx hash once the RPC accepted it. */
  send(to: string, wei: bigint): Promise<string>;
}

export interface FaucetStore {
  /** The latest claim by this account or this wallet. */
  lastClaimAt(accountId: string, wallet: string): Promise<Date | undefined>;
  countSince(since: Date): Promise<number>;
  record(claim: {
    readonly accountId: string;
    readonly wallet: string;
    readonly amountWei: bigint;
    readonly txHash: string;
    readonly at: Date;
  }): Promise<void>;
}

export interface Faucet {
  /** `wallet`: the account's linked wallet (lowercase), null when none. */
  view(accountId: string, wallet: string | null): Promise<FaucetView>;
  claim(accountId: string, wallet: string | null): Promise<FaucetClaimResponse>;
}

export interface FaucetDeps {
  readonly config: FaucetConfig;
  readonly chain: FaucetChain;
  readonly store: FaucetStore;
  /** Finished matches; default: the progression store. */
  readonly matchesPlayed?: (accountId: string) => Promise<number>;
  readonly now?: () => Date;
}

export function createFaucet(deps: FaucetDeps): Faucet {
  const { config, chain, store } = deps;
  const matchesPlayed = deps.matchesPlayed ?? (async (id: string) => (await getProgression(id)).matchesPlayed);
  const now = deps.now ?? (() => new Date());

  async function balance(address: string): Promise<bigint> {
    try {
      return await chain.balanceOf(address);
    } catch (err) {
      console.error("[faucet] balance read failed:", err);
      throw serverError("CHAIN_UNAVAILABLE", "Could not read a balance from the chain");
    }
  }

  async function check(
    accountId: string,
    wallet: string | null,
  ): Promise<{ readonly status: FaucetStatus; readonly nextClaimAt: Date | null }> {
    if (wallet === null) return { status: "linkWallet", nextClaimAt: null };
    if ((await matchesPlayed(accountId)) < 1) return { status: "playFirst", nextClaimAt: null };
    const at = now();
    const last = await store.lastClaimAt(accountId, wallet);
    if (last && last.getTime() + config.cooldownMs > at.getTime()) {
      return { status: "cooldown", nextClaimAt: new Date(last.getTime() + config.cooldownMs) };
    }
    if ((await store.countSince(new Date(at.getTime() - DAY_MS))) >= config.dailyLimit) {
      return { status: "empty", nextClaimAt: null };
    }
    if ((await balance(chain.address)) < config.amountWei) return { status: "empty", nextClaimAt: null };
    if ((await balance(wallet)) >= config.maxBalanceWei) return { status: "funded", nextClaimAt: null };
    return { status: "ready", nextClaimAt: null };
  }

  async function claimNow(accountId: string, wallet: string | null): Promise<FaucetClaimResponse> {
    const { status } = await check(accountId, wallet);
    if (status === "empty") throw serverError("FAUCET_UNAVAILABLE", "The faucet is out of test ETH for now");
    if (status !== "ready" || wallet === null)
      throw serverError("FAUCET_NOT_READY", `Faucet claim not ready: ${status}`);
    let txHash: string;
    try {
      txHash = await chain.send(wallet, config.amountWei);
    } catch (err) {
      console.error(`[faucet] send to ${wallet} failed:`, err);
      throw serverError("FAUCET_UNAVAILABLE", "The faucet could not send right now");
    }
    const at = now();
    // The ETH is already on its way: a failed write must not turn into an error the player retries.
    await store
      .record({ accountId, wallet, amountWei: config.amountWei, txHash, at })
      .catch((err: unknown) => console.error(`[faucet] claim ${txHash} sent but not recorded:`, err));
    return {
      txHash,
      amountWei: config.amountWei.toString(),
      nextClaimAt: new Date(at.getTime() + config.cooldownMs).toISOString(),
    };
  }

  let tail: Promise<unknown> = Promise.resolve();
  return {
    async view(accountId, wallet) {
      const { status, nextClaimAt } = await check(accountId, wallet);
      return { status, amountWei: config.amountWei.toString(), nextClaimAt: nextClaimAt?.toISOString() ?? null };
    },
    claim(accountId, wallet) {
      const run = tail.then(() => claimNow(accountId, wallet));
      tail = run.catch(() => undefined);
      return run;
    },
  };
}

// -- store ------------------------------------------------------------

export function createInMemoryFaucetStore(): FaucetStore {
  const claims: { accountId: string; wallet: string; at: Date }[] = [];
  return {
    async lastClaimAt(accountId, wallet) {
      const mine = claims.filter((c) => c.accountId === accountId || c.wallet === wallet);
      return mine.at(-1)?.at;
    },
    async countSince(since) {
      return claims.filter((c) => c.at >= since).length;
    },
    async record({ accountId, wallet, at }) {
      claims.push({ accountId, wallet, at });
    },
  };
}

function createPostgresFaucetStore(pg: Pool): FaucetStore {
  return {
    async lastClaimAt(accountId, wallet) {
      const { rows } = await pg.query<{ at: Date | null }>(
        `SELECT max(created_at) AS at FROM faucet_claims WHERE account_id = $1 OR wallet = $2`,
        [accountId, wallet],
      );
      return rows[0]?.at ?? undefined;
    },
    async countSince(since) {
      const { rows } = await pg.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM faucet_claims WHERE created_at >= $1`,
        [since],
      );
      return rows[0]?.n ?? 0;
    },
    async record({ accountId, wallet, amountWei, txHash, at }) {
      await pg.query(
        `INSERT INTO faucet_claims (account_id, wallet, amount_wei, tx_hash, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [accountId, wallet, amountWei.toString(), txHash, at],
      );
    },
  };
}

// -- production wiring --------------------------------------------------

function positive(name: string, raw: string): number {
  const value = Number(raw);
  // A NaN cooldown would compare false and let every claim through.
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number, got "${raw}"`);
  return value;
}

/** FAUCET_* env -> config. Throws on a malformed value. */
export function loadFaucetConfig(env: NodeJS.ProcessEnv = process.env): FaucetConfig {
  const amountWei = parseEther(env.FAUCET_AMOUNT_ETH || "0.001");
  if (amountWei <= 0n) throw new Error("FAUCET_AMOUNT_ETH must be above 0");
  return {
    amountWei,
    maxBalanceWei: parseEther(env.FAUCET_MAX_BALANCE_ETH || "0.001"),
    cooldownMs: positive("FAUCET_COOLDOWN_HOURS", env.FAUCET_COOLDOWN_HOURS || "24") * 60 * 60 * 1000,
    dailyLimit: positive("FAUCET_DAILY_LIMIT", env.FAUCET_DAILY_LIMIT || "50"),
  };
}

function createViemFaucetChain(rpcUrl: string, privateKey: Hex): FaucetChain {
  const account = privateKeyToAccount(privateKey);
  const client = createWalletClient({
    account,
    chain: giwaSepolia,
    transport: http(rpcUrl, { timeout: 10_000, retryCount: 1 }),
  }).extend(publicActions);
  return {
    address: account.address,
    balanceOf: (address) => client.getBalance({ address: address as Address }),
    send: (to, wei) => client.sendTransaction({ to: to as Address, value: wei }),
  };
}

/**
 * The faucet when FAUCET_PRIVATE_KEY is set, else undefined (GET /faucet/me
 * then says "disabled"). A bad key or amount disables the faucet with a log
 * line instead of stopping the game server from booting.
 */
export function createDefaultFaucet(
  env: NodeJS.ProcessEnv = process.env,
  pg: Pool | undefined = defaultPool,
): Faucet | undefined {
  const key = env.FAUCET_PRIVATE_KEY;
  if (!key) return undefined;
  try {
    const chain = createViemFaucetChain(loadChainConfig(env).rpcUrl, key as Hex);
    const faucet = createFaucet({
      config: loadFaucetConfig(env),
      chain,
      store: pg ? createPostgresFaucetStore(pg) : createInMemoryFaucetStore(),
    });
    console.log(`[faucet] enabled, sending from ${chain.address}`);
    return faucet;
  } catch (err) {
    console.error("[faucet] disabled: bad FAUCET_* config:", err instanceof Error ? err.message : err);
    return undefined;
  }
}
