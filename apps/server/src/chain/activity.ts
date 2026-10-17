/**
 * User activity with the live contracts on GIWA Sepolia, for the back office
 * Metrics page (../admin/onchainMetrics.ts aggregates it). Read-only:
 * eth_getLogs from the deploy block, plus a few view calls.
 *
 * - Events: USER_EVENT_NAMES below says which events are user transactions
 *   and whose wallet each one is (apps/server/API.md §7 has the same table).
 *   SkillFactory and SkillRegistry have none: every function on them needs
 *   a platform role.
 * - Chunks: eth_getLogs over at most LOG_CHUNK_BLOCKS blocks (the public RPC
 *   rejects anything wider), CHUNKS_IN_FLIGHT at a time.
 * - Head: the chain's `safe` block, a few minutes behind `latest`, so cached
 *   logs never need rolling back after a reorg.
 * - Timestamps: from the log's `blockTimestamp` (GIWA's RPC sends it), else
 *   one getBlock per block, BLOCKS_IN_FLIGHT at a time.
 * - Cache: events and their blocks' timestamps are kept for good; a refresh
 *   scans only the blocks after the last one scanned. A completed scan is
 *   served for `ttlMs` without touching the RPC.
 * - Failures never throw: read() reports the error next to the last completed
 *   scan (if any), and the RPC is left alone for `retryAfterMs`. A refresh
 *   that outlasts `waitMs` keeps running in the background while the caller
 *   gets what is there now.
 */

import {
  DEFAULT_CHAIN_ID,
  getDeployment,
  giwaSepolia,
  hasDeployment,
  marketplaceAbi,
  skillCollectionAbi,
  type ContractName,
  type Deployment,
} from "@thebingofi/chain";
import { createPublicClient, getAbiItem, http, type Address, type PublicClient } from "viem";

import { loadChainConfig } from "./config.ts";

/** Probed 2026-10-16: https://sepolia-rpc.giwa.io/ answers "block range greater than 10000 max" above this. */
export const LOG_CHUNK_BLOCKS = 10_000;
/** One batched request per round. 6 scanned ~930k blocks in under 8s; 12 got rate limited mid-scan. */
export const CHUNKS_IN_FLIGHT = 6;
/** Block timestamps fetched per round. */
const BLOCKS_IN_FLIGHT = 50;
export const SCAN_TTL_MS = 2 * 60_000;
export const RETRY_AFTER_MS = 30_000;
/** How long read() waits for a refresh before answering with what it has. */
export const READ_WAIT_MS = 8_000;

/**
 * Contracts v2: Deploy.s.sol created all four in this block
 * (contracts/broadcast/Deploy.s.sol/91342/run-latest.json). A redeploy only
 * creates contracts later, so this stays a safe place to start scanning.
 */
export const DEPLOY_BLOCK = 37_886_006;
/** Sent every Deploy.s.sol and SeedSkills.s.sol transaction (contracts/broadcast/*.s.sol/91342/run-latest.json). */
export const DEPLOYER: Address = "0xda50dbbb2f23ed79f20d433396f6dbcb7ef2a674";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const PURCHASED = getAbiItem({ abi: marketplaceAbi, name: "Purchased" });
const VOUCHER_REDEEMED = getAbiItem({ abi: marketplaceAbi, name: "VoucherRedeemed" });
const TRANSFER_SINGLE = getAbiItem({ abi: skillCollectionAbi, name: "TransferSingle" });
const TRANSFER_BATCH = getAbiItem({ abi: skillCollectionAbi, name: "TransferBatch" });
const APPROVAL_FOR_ALL = getAbiItem({ abi: skillCollectionAbi, name: "ApprovalForAll" });
const USER_EVENTS = [PURCHASED, VOUCHER_REDEEMED, TRANSFER_SINGLE, TRANSFER_BATCH, APPROVAL_FOR_ALL] as const;
const VIEWS = [
  getAbiItem({ abi: marketplaceAbi, name: "owner" }),
  getAbiItem({ abi: marketplaceAbi, name: "treasury" }),
] as const;

/**
 * The user events per contract and the wallet each is attributed to:
 * - Marketplace `Purchased`: `buyer`, the wallet that called buy() and paid `total`.
 * - Marketplace `VoucherRedeemed`: `to`, the wallet the voucher mints to
 *   (anyone may submit a voucher, so this is the player, not the sender).
 * - SkillCollection `TransferSingle` / `TransferBatch` from a holder (not a
 *   mint, which the Marketplace event above already counts): `operator`, the
 *   wallet that called the transfer or burn.
 * - SkillCollection `ApprovalForAll`: `account`, the holder who set it.
 */
export const USER_EVENT_NAMES: Readonly<Record<"Marketplace" | "SkillCollection", readonly string[]>> = {
  Marketplace: ["Purchased", "VoucherRedeemed"],
  SkillCollection: ["TransferSingle (not mints)", "TransferBatch (not mints)", "ApprovalForAll"],
};

export type ActivityKind = "purchase" | "voucher" | "transfer" | "approval";

export interface ActivityEvent {
  readonly kind: ActivityKind;
  readonly block: number;
  readonly txHash: string;
  /** The wallet the event is attributed to (see USER_EVENT_NAMES), lowercase. */
  readonly wallet: string;
  /** `Purchased.total` in wei; 0n for the other kinds. */
  readonly wei: bigint;
}

export interface ExcludedAddress {
  /** Lowercase. */
  readonly address: string;
  readonly sources: readonly string[];
}

export interface ScannedContract {
  readonly name: ContractName;
  readonly address: Address;
  readonly deployBlock: number;
  /** Empty: the contract has no user-callable function. */
  readonly userEvents: readonly string[];
}

export interface ActivityScan {
  readonly events: readonly ActivityEvent[];
  /** Unix seconds of every block that has an event. */
  readonly blockTimes: ReadonlyMap<number, number>;
  readonly scannedToBlock: number;
  /** Unix seconds of `scannedToBlock`. */
  readonly scannedToTime: number;
  /** The listed addresses plus the owners and treasury read from the contracts during this scan. */
  readonly defaultExcluded: readonly ExcludedAddress[];
  /** Epoch ms. */
  readonly completedAt: number;
}

export interface ActivityRead {
  /** The latest completed scan; null until one completes. */
  readonly scan: ActivityScan | null;
  /** Why the latest refresh failed or is not done yet; null when `scan` is current. */
  readonly error: string | null;
}

export interface ActivityScanner {
  readonly chainId: number;
  readonly contracts: readonly ScannedContract[];
  /** Excluded whatever the chain says; a completed scan adds the owners it read. */
  readonly listedExcluded: readonly ExcludedAddress[];
  /** Never throws. */
  read(): Promise<ActivityRead>;
}

export interface ActivityScannerOptions {
  readonly client: Pick<PublicClient, "getBlock" | "getLogs" | "readContract">;
  readonly chainId: number;
  readonly addresses: Readonly<Record<ContractName, Address>>;
  readonly deployBlock: number;
  readonly listedExcluded: readonly ExcludedAddress[];
  readonly chunkBlocks?: number;
  readonly ttlMs?: number;
  readonly retryAfterMs?: number;
  readonly waitMs?: number;
  readonly now?: () => number;
  readonly log?: (message: string, err: unknown) => void;
}

/** Merges sources per address, first appearance first. */
export function mergeExcluded(entries: readonly { address: string; source: string }[]): ExcludedAddress[] {
  const byAddress = new Map<string, string[]>();
  for (const { address, source } of entries) {
    const key = address.toLowerCase();
    if (key === ZERO_ADDRESS) continue;
    const sources = byAddress.get(key) ?? [];
    if (!sources.includes(source)) sources.push(source);
    byAddress.set(key, sources);
  }
  return [...byAddress].map(([address, sources]) => ({ address, sources }));
}

/** viem's short message and the first line of its cause, no request bodies: this reaches the admin page. */
export function describeRpcError(err: unknown): string {
  const firstLine = (text: string): string => text.split("\n")[0]!.trim();
  let line = String(err);
  if (err instanceof Error) {
    const { shortMessage, details } = err as Error & { shortMessage?: string; details?: string };
    line = firstLine(shortMessage ?? err.message);
    const cause = details ? firstLine(details) : "";
    if (cause && cause !== line) line = `${line} (${cause})`;
  }
  line = firstLine(line);
  return `GIWA Sepolia RPC: ${line.length > 200 ? `${line.slice(0, 199)}…` : line}`;
}

export function createActivityScanner(opts: ActivityScannerOptions): ActivityScanner {
  const { client, addresses } = opts;
  const chunkBlocks = opts.chunkBlocks ?? LOG_CHUNK_BLOCKS;
  const ttlMs = opts.ttlMs ?? SCAN_TTL_MS;
  const retryAfterMs = opts.retryAfterMs ?? RETRY_AFTER_MS;
  const waitMs = opts.waitMs ?? READ_WAIT_MS;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((message, err) => console.warn(message, err));
  const marketplace = addresses.Marketplace.toLowerCase();
  const collection = addresses.SkillCollection.toLowerCase();

  const contract = (name: ContractName, userEvents: readonly string[]): ScannedContract => ({
    name,
    address: addresses[name],
    deployBlock: opts.deployBlock,
    userEvents,
  });
  const contracts = [
    contract("Marketplace", USER_EVENT_NAMES.Marketplace),
    contract("SkillCollection", USER_EVENT_NAMES.SkillCollection),
    contract("SkillFactory", []),
    contract("SkillRegistry", []),
  ];

  // Progress survives a failed refresh: the next one carries on from `nextBlock`.
  const events: ActivityEvent[] = [];
  const blockTimes = new Map<number, number>();
  let nextBlock = opts.deployBlock;
  let targetBlock: number | null = null;

  let scan: ActivityScan | null = null;
  let failure: { readonly at: number; readonly message: string } | null = null;
  let inflight: Promise<ActivityScan> | null = null;

  function toEvent(entry: Awaited<ReturnType<typeof fetchLogs>>[number]): ActivityEvent | null {
    if (entry.blockNumber === null || entry.transactionHash === null) return null;
    const at = entry.address.toLowerCase();
    const base = { block: Number(entry.blockNumber), txHash: entry.transactionHash.toLowerCase() };
    switch (entry.eventName) {
      case "Purchased":
        return at === marketplace
          ? { ...base, kind: "purchase", wallet: entry.args.buyer.toLowerCase(), wei: entry.args.total }
          : null;
      case "VoucherRedeemed":
        return at === marketplace ? { ...base, kind: "voucher", wallet: entry.args.to.toLowerCase(), wei: 0n } : null;
      case "TransferSingle":
      case "TransferBatch":
        // A mint (from the zero address) is the Marketplace's purchase or voucher, counted there.
        return at === collection && entry.args.from.toLowerCase() !== ZERO_ADDRESS
          ? { ...base, kind: "transfer", wallet: entry.args.operator.toLowerCase(), wei: 0n }
          : null;
      case "ApprovalForAll":
        return at === collection
          ? { ...base, kind: "approval", wallet: entry.args.account.toLowerCase(), wei: 0n }
          : null;
    }
  }

  function fetchLogs(fromBlock: number, toBlock: number) {
    return client.getLogs({
      address: [addresses.Marketplace, addresses.SkillCollection],
      events: USER_EVENTS,
      fromBlock: BigInt(fromBlock),
      toBlock: BigInt(toBlock),
      strict: true,
    });
  }

  async function fetchBlockTimes(blocks: readonly number[]): Promise<Map<number, number>> {
    const times = new Map<number, number>();
    for (let i = 0; i < blocks.length; i += BLOCKS_IN_FLIGHT) {
      const round = blocks.slice(i, i + BLOCKS_IN_FLIGHT);
      const fetched = await Promise.all(round.map((n) => client.getBlock({ blockNumber: BigInt(n) })));
      fetched.forEach((block, j) => times.set(round[j]!, Number(block.timestamp)));
    }
    return times;
  }

  /** Every contract's owner() (its default admin) and the Marketplace's treasury(), read now. */
  async function readOwners(): Promise<{ address: string; source: string }[]> {
    // Every contract's owner() is AccessControlDefaultAdminRules', so one ABI item serves all four.
    const [treasury, ...owners] = await Promise.all([
      client.readContract({ address: addresses.Marketplace, abi: VIEWS, functionName: "treasury" }),
      ...contracts.map((c) => client.readContract({ address: c.address, abi: VIEWS, functionName: "owner" })),
    ]);
    return [
      ...owners.map((address, i) => ({ address, source: `${contracts[i]!.name} owner()` })),
      { address: treasury, source: "Marketplace treasury()" },
    ];
  }

  async function run(): Promise<ActivityScan> {
    const head = await client.getBlock({ blockTag: "safe" });
    const target = Number(head.number);
    targetBlock = target;
    while (nextBlock <= target) {
      const ranges: [number, number][] = [];
      for (let from = nextBlock; from <= target && ranges.length < CHUNKS_IN_FLIGHT; from += chunkBlocks) {
        ranges.push([from, Math.min(from + chunkBlocks - 1, target)]);
      }
      const logs = (await Promise.all(ranges.map(([from, to]) => fetchLogs(from, to)))).flat();
      const found: ActivityEvent[] = [];
      const times = new Map<number, number>();
      for (const entry of logs) {
        const event = toEvent(entry);
        if (!event) continue;
        found.push(event);
        // GIWA's RPC puts the block time on every log; other providers may not.
        if (entry.blockTimestamp != null) times.set(event.block, Number(entry.blockTimestamp));
      }
      const untimed = [...new Set(found.map((e) => e.block))].filter((b) => !blockTimes.has(b) && !times.has(b));
      for (const [block, time] of await fetchBlockTimes(untimed)) times.set(block, time);
      // Commit the round only once all of it is in.
      for (const [block, time] of times) blockTimes.set(block, time);
      events.push(...found);
      nextBlock = ranges.at(-1)![1] + 1;
    }
    const defaultExcluded = mergeExcluded([
      ...opts.listedExcluded.flatMap((e) => e.sources.map((source) => ({ address: e.address, source }))),
      ...(await readOwners()),
    ]);
    return {
      events: [...events],
      blockTimes: new Map(blockTimes),
      scannedToBlock: nextBlock - 1,
      scannedToTime: Number(head.timestamp),
      defaultExcluded,
      completedAt: now(),
    };
  }

  function refresh(): Promise<ActivityScan> {
    if (!inflight) {
      inflight = run()
        .then(
          (done) => {
            scan = done;
            failure = null;
            return done;
          },
          (err: unknown) => {
            failure = { at: now(), message: describeRpcError(err) };
            log("[chain] activity scan failed:", err);
            throw err;
          },
        )
        .finally(() => {
          inflight = null;
        });
      // Whoever stops waiting early must not leave the rejection unhandled.
      inflight.catch(() => {});
    }
    return inflight;
  }

  /** "done" / "failed" once `job` settles, "waiting" if it takes longer than waitMs. */
  function settleWithin(job: Promise<unknown>): Promise<"done" | "failed" | "waiting"> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"waiting">((resolve) => {
      timer = setTimeout(() => resolve("waiting"), waitMs);
      timer.unref?.();
    });
    return Promise.race([
      job.then(
        () => "done" as const,
        () => "failed" as const,
      ),
      timeout,
    ]).finally(() => clearTimeout(timer));
  }

  return {
    chainId: opts.chainId,
    contracts,
    listedExcluded: opts.listedExcluded,
    async read() {
      const at = now();
      if (scan && at - scan.completedAt < ttlMs) return { scan, error: null };
      if (!inflight && failure && at - failure.at < retryAfterMs) return { scan, error: failure.message };
      const outcome = await settleWithin(refresh());
      if (outcome === "done") return { scan, error: null };
      if (outcome === "failed") return { scan, error: failure?.message ?? "GIWA Sepolia RPC: scan failed" };
      // Still running: an earlier scan is complete up to its own block; with none, say how far it got.
      if (scan) return { scan, error: null };
      if (targetBlock === null) return { scan: null, error: "Waiting for the GIWA Sepolia RPC; refresh in a moment." };
      const blocks = (n: number) => n.toLocaleString("en-US");
      const progress = `${blocks(nextBlock - opts.deployBlock)} of ${blocks(targetBlock - opts.deployBlock + 1)} blocks`;
      return {
        scan: null,
        error: `The first scan of GIWA Sepolia is still running (${progress}); refresh in a moment.`,
      };
    },
  };
}

/**
 * A deployment named by env, for staging's own contracts on the same chain: all of REGISTRY_ADDRESS,
 * COLLECTION_ADDRESS, MARKETPLACE_ADDRESS, FACTORY_ADDRESS and TREASURY_ADDRESS, else null.
 */
export function envDeployment(env: NodeJS.ProcessEnv): Deployment | null {
  const { REGISTRY_ADDRESS, COLLECTION_ADDRESS, MARKETPLACE_ADDRESS, FACTORY_ADDRESS, TREASURY_ADDRESS } = env;
  if (!REGISTRY_ADDRESS || !COLLECTION_ADDRESS || !MARKETPLACE_ADDRESS || !FACTORY_ADDRESS || !TREASURY_ADDRESS) {
    return null;
  }
  return {
    chainId: DEFAULT_CHAIN_ID,
    contracts: {
      SkillRegistry: REGISTRY_ADDRESS as Address,
      SkillCollection: COLLECTION_ADDRESS as Address,
      Marketplace: MARKETPLACE_ADDRESS as Address,
      SkillFactory: FACTORY_ADDRESS as Address,
    },
    treasury: TREASURY_ADDRESS as Address,
    timestamp: 0,
  };
}

/**
 * The scanner over the env-named deployment, else the one committed in
 * @thebingofi/chain, on RPC_URL (default: the public GIWA Sepolia RPC);
 * undefined when neither exists. Building it never calls the RPC.
 */
export function createDefaultActivityScanner(
  env: NodeJS.ProcessEnv = process.env,
  deployment: Deployment | null = envDeployment(env) ??
    (hasDeployment(DEFAULT_CHAIN_ID) ? getDeployment(DEFAULT_CHAIN_ID) : null),
): ActivityScanner | undefined {
  if (!deployment) return undefined;
  const client = createPublicClient({
    chain: giwaSepolia,
    // One HTTP request per round of chunks or block timestamps.
    transport: http(loadChainConfig(env).rpcUrl, {
      batch: { batchSize: BLOCKS_IN_FLIGHT },
      timeout: 15_000,
      retryCount: 2,
    }),
  });
  return createActivityScanner({
    client,
    chainId: deployment.chainId,
    addresses: deployment.contracts,
    deployBlock: DEPLOY_BLOCK,
    listedExcluded: mergeExcluded([
      { address: DEPLOYER, source: "Deployer (Deploy.s.sol broadcast)" },
      { address: deployment.treasury, source: `Treasury (contracts/deployments/${deployment.chainId}.json)` },
    ]),
  });
}
