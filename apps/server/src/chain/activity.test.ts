/**
 * The on-chain activity scanner (./activity.ts) over a real viem client whose
 * transport is a scripted JSON-RPC stub: chunked eth_getLogs, event
 * attribution, block timestamps, the cache, and RPC failures. No network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { marketplaceAbi, skillCollectionAbi, type ContractName } from "@thebingofi/chain";
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionResult,
  numberToHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";

import {
  CHUNKS_IN_FLIGHT,
  createActivityScanner,
  createDefaultActivityScanner,
  envDeployment,
  DEPLOY_BLOCK,
  DEPLOYER,
  describeRpcError,
  mergeExcluded,
  type ActivityScannerOptions,
} from "./activity.ts";

const MARKETPLACE: Address = "0x00000000000000000000000000000000000000aa";
const COLLECTION: Address = "0x00000000000000000000000000000000000000cc";
const ADDRESSES: Record<ContractName, Address> = {
  Marketplace: MARKETPLACE,
  SkillCollection: COLLECTION,
  SkillFactory: "0x00000000000000000000000000000000000000fa",
  SkillRegistry: "0x00000000000000000000000000000000000000ee",
};
const ZERO: Address = "0x0000000000000000000000000000000000000000";
const OWNER: Address = "0x00000000000000000000000000000000000000d0";
const TREASURY: Address = "0x00000000000000000000000000000000000000d1";
const DEPLOY = 1_000;

const wallet = (c: string): Address => `0x${c.repeat(40)}`;
const tx = (n: number): Hex => numberToHex(n, { size: 32 });

interface RpcLog {
  readonly address: Address;
  readonly topics: readonly Hex[];
  readonly data: Hex;
  readonly blockNumber: number;
  readonly transactionHash: Hex;
  /** Omitted: the provider leaves blockTimestamp off its logs. */
  readonly withTime: boolean;
}

/** An RPC log for `eventName` with `args`, encoded the way the contract emits it. */
function log(
  abi: Abi,
  address: Address,
  eventName: string,
  args: Record<string, unknown>,
  at: { block: number; tx: number; withTime?: boolean },
): RpcLog {
  const item = abi.find((x) => x.type === "event" && x.name === eventName);
  assert.ok(item && item.type === "event");
  const unindexed = item.inputs.filter((input) => !input.indexed);
  return {
    address,
    topics: encodeEventTopics({ abi: [item], eventName, args } as never) as Hex[],
    data: encodeAbiParameters(
      unindexed,
      unindexed.map((input) => args[input.name!]),
    ),
    blockNumber: at.block,
    transactionHash: tx(at.tx),
    withTime: at.withTime ?? true,
  };
}

/** Block `n` is 10 seconds after block `n - 1`; DEPLOY sits at 2026-10-12T00:00:00Z. */
const timeOf = (block: number): number => Date.parse("2026-10-12T00:00:00Z") / 1000 + (block - DEPLOY) * 10;

/** A JSON-RPC stub serving `logs` up to the `safe` head, recording every call. */
function chain(opts: { logs: RpcLog[]; safe: number }) {
  const state = {
    ...opts,
    calls: [] as { method: string; params: unknown }[],
    ranges: [] as [number, number][],
    blockReads: [] as number[],
    /** Throws for the call it returns true for. */
    fail: (_method: string, _params: unknown): boolean => false,
    /** Method -> a promise the stub awaits before answering it (a slow RPC). */
    gates: new Map<string, Promise<void>>(),
  };
  const views = [...marketplaceAbi];
  const client = createPublicClient({
    transport: custom(
      {
        async request({ method, params }: { method: string; params: unknown }) {
          state.calls.push({ method, params });
          await state.gates.get(method);
          if (state.fail(method, params)) throw new Error("connect ECONNREFUSED 127.0.0.1:8545\n    at somewhere");
          const p = params as unknown[];
          switch (method) {
            case "eth_getBlockByNumber": {
              const tag = p[0] as string;
              const number = tag === "safe" ? state.safe : Number(BigInt(tag));
              if (tag !== "safe") state.blockReads.push(number);
              return {
                number: numberToHex(number),
                hash: tx(number),
                timestamp: numberToHex(timeOf(number)),
                transactions: [],
              };
            }
            case "eth_getLogs": {
              const filter = p[0] as { address: Address[]; topics: [Hex[]]; fromBlock: Hex; toBlock: Hex };
              const [from, to] = [Number(BigInt(filter.fromBlock)), Number(BigInt(filter.toBlock))];
              state.ranges.push([from, to]);
              const addresses = filter.address.map((a) => a.toLowerCase());
              return state.logs
                .filter((l) => l.blockNumber >= from && l.blockNumber <= to)
                .filter((l) => addresses.includes(l.address) && filter.topics[0].includes(l.topics[0]!))
                .map((l, i) => ({
                  address: l.address,
                  topics: l.topics,
                  data: l.data,
                  blockNumber: numberToHex(l.blockNumber),
                  blockHash: tx(l.blockNumber),
                  ...(l.withTime ? { blockTimestamp: numberToHex(timeOf(l.blockNumber)) } : {}),
                  transactionHash: l.transactionHash,
                  transactionIndex: "0x0",
                  logIndex: numberToHex(i),
                  removed: false,
                }));
            }
            case "eth_call": {
              const call = p[0] as { to: Address; data: Hex };
              const { functionName } = decodeFunctionData({ abi: views, data: call.data });
              const result =
                functionName === "treasury" ? TREASURY : call.to === ADDRESSES.SkillRegistry ? ZERO : OWNER;
              return encodeFunctionResult({ abi: views, functionName, result } as never);
            }
            default:
              throw new Error(`unexpected ${method}`);
          }
        },
      },
      // One failure is one failure: no transport-level retries.
      { retryCount: 0 },
    ),
  });
  return { state, client };
}

function scanner(rpc: ReturnType<typeof chain>, overrides: Partial<ActivityScannerOptions> = {}) {
  let clock = 0;
  const logged: unknown[] = [];
  const s = createActivityScanner({
    client: rpc.client,
    chainId: 91342,
    addresses: ADDRESSES,
    deployBlock: DEPLOY,
    listedExcluded: [{ address: DEPLOYER, sources: ["Deployer"] }],
    chunkBlocks: 10,
    ttlMs: 60_000,
    retryAfterMs: 30_000,
    waitMs: 1_000,
    now: () => clock,
    log: (_message, err) => logged.push(err),
    ...overrides,
  });
  return { scanner: s, advance: (ms: number) => (clock += ms), logged };
}

/** One of each user event, plus the ones that must not count. */
function fixtureLogs(): RpcLog[] {
  return [
    // tx 1: a purchase and its mint (TransferSingle from the zero address).
    log(
      marketplaceAbi,
      MARKETPLACE,
      "Purchased",
      { buyer: wallet("a"), id: 1n, amount: 1n, total: 500n },
      { block: 1_003, tx: 1 },
    ),
    log(
      skillCollectionAbi,
      COLLECTION,
      "TransferSingle",
      { operator: MARKETPLACE, from: ZERO, to: wallet("a"), id: 1n, value: 1n },
      { block: 1_003, tx: 1 },
    ),
    // tx 2: a holder transfer by an approved operator; the operator is who transacted.
    log(
      skillCollectionAbi,
      COLLECTION,
      "TransferBatch",
      { operator: wallet("c"), from: wallet("a"), to: wallet("b"), ids: [1n, 2n], values: [1n, 1n] },
      { block: 1_012, tx: 2, withTime: false },
    ),
    // tx 3: a burn (to the zero address) by the holder.
    log(
      skillCollectionAbi,
      COLLECTION,
      "TransferSingle",
      { operator: wallet("b"), from: wallet("b"), to: ZERO, id: 2n, value: 1n },
      { block: 1_012, tx: 3, withTime: false },
    ),
    // tx 4: an approval; tx 5: a voucher relayed by someone, credited to the player.
    log(
      skillCollectionAbi,
      COLLECTION,
      "ApprovalForAll",
      { account: wallet("d"), operator: wallet("9"), approved: true },
      { block: 1_021, tx: 4 },
    ),
    log(
      marketplaceAbi,
      MARKETPLACE,
      "VoucherRedeemed",
      { to: wallet("e"), id: 3n, amount: 2n, nonce: 7n, signer: wallet("5") },
      { block: 1_024, tx: 5 },
    ),
    // A Purchased-shaped log from the collection is not a purchase.
    log(
      marketplaceAbi,
      COLLECTION,
      "Purchased",
      { buyer: wallet("f"), id: 1n, amount: 1n, total: 9n },
      { block: 1_024, tx: 6 },
    ),
    // Admin events never match the user-event filter.
    log(marketplaceAbi, MARKETPLACE, "SaleOpenSet", { id: 1n, open: false }, { block: 1_005, tx: 7 }),
  ];
}

test("scans from the deploy block to the safe head in ranges of at most chunkBlocks", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  const { scanner: s } = scanner(rpc);
  const { scan, error } = await s.read();
  assert.equal(error, null);
  assert.deepEqual(rpc.state.ranges, [
    [1_000, 1_009],
    [1_010, 1_019],
    [1_020, 1_025],
  ]);
  assert.equal(scan?.scannedToBlock, 1_025);
  assert.equal(scan?.scannedToTime, timeOf(1_025));
});

test("attributes each user event to the wallet that acted; mints, admin events and wrong addresses don't count", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  const { scan } = await scanner(rpc).scanner.read();
  assert.deepEqual(
    scan?.events.map((e) => [e.kind, e.block, e.txHash, e.wallet, e.wei]),
    [
      ["purchase", 1_003, tx(1), wallet("a"), 500n],
      ["transfer", 1_012, tx(2), wallet("c"), 0n],
      ["transfer", 1_012, tx(3), wallet("b"), 0n],
      ["approval", 1_021, tx(4), wallet("d"), 0n],
      ["voucher", 1_024, tx(5), wallet("e"), 0n],
    ],
  );
});

test("block times come from the logs; only a block whose logs lack one is read, once", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  const { scanner: s, advance } = scanner(rpc);
  const { scan } = await s.read();
  assert.deepEqual(rpc.state.blockReads, [1_012], "1,012's logs carry no blockTimestamp");
  assert.deepEqual(
    [...scan!.blockTimes].sort(([a], [b]) => a - b),
    [1_003, 1_012, 1_021, 1_024].map((b) => [b, timeOf(b)]),
  );

  // A later untimed log in a block already known is not read again.
  rpc.state.logs.push(
    log(
      skillCollectionAbi,
      COLLECTION,
      "ApprovalForAll",
      { account: wallet("a"), operator: wallet("9"), approved: false },
      { block: 1_030, tx: 8, withTime: false },
    ),
  );
  rpc.state.safe = 1_035;
  advance(60_000);
  await s.read();
  assert.deepEqual(rpc.state.blockReads, [1_012, 1_030]);
});

test("cache: no RPC within the TTL; a refresh scans only the new blocks", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  const { scanner: s, advance } = scanner(rpc);
  const first = await s.read();
  const calls = rpc.state.calls.length;

  advance(59_999);
  assert.equal((await s.read()).scan, first.scan, "the same snapshot");
  assert.equal(rpc.state.calls.length, calls, "no RPC at all");

  rpc.state.safe = 1_041;
  rpc.state.logs.push(
    log(
      marketplaceAbi,
      MARKETPLACE,
      "Purchased",
      { buyer: wallet("b"), id: 2n, amount: 1n, total: 700n },
      { block: 1_040, tx: 9 },
    ),
  );
  advance(1);
  const second = await s.read();
  assert.deepEqual(rpc.state.ranges.slice(3), [
    [1_026, 1_035],
    [1_036, 1_041],
  ]);
  assert.equal(second.scan?.scannedToBlock, 1_041);
  assert.equal(second.scan?.events.length, 6);
  assert.equal(first.scan?.events.length, 5, "an earlier snapshot never changes");
});

test("concurrent reads share one scan", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  const { scanner: s } = scanner(rpc);
  const [a, b] = await Promise.all([s.read(), s.read()]);
  assert.equal(a.scan, b.scan);
  assert.equal(rpc.state.ranges.length, 3);
});

test("default exclusions: the listed addresses plus every owner() and treasury(), merged; the zero address dropped", async () => {
  const rpc = chain({ logs: [], safe: 1_005 });
  const { scanner: s } = scanner(rpc, {
    listedExcluded: [
      { address: DEPLOYER, sources: ["Deployer"] },
      { address: TREASURY, sources: ["Treasury (deployment)"] },
    ],
  });
  assert.deepEqual(s.listedExcluded.length, 2);
  const { scan } = await s.read();
  assert.deepEqual(scan?.defaultExcluded, [
    { address: DEPLOYER, sources: ["Deployer"] },
    { address: TREASURY, sources: ["Treasury (deployment)", "Marketplace treasury()"] },
    { address: OWNER, sources: ["Marketplace owner()", "SkillCollection owner()", "SkillFactory owner()"] },
  ]);
});

test("RPC down: read() never throws, reports the error, and leaves the RPC alone for retryAfterMs", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  rpc.state.fail = () => true;
  const { scanner: s, advance, logged } = scanner(rpc);
  const down = await s.read();
  assert.equal(down.scan, null);
  assert.equal(down.error, "GIWA Sepolia RPC: An unknown RPC error occurred. (connect ECONNREFUSED 127.0.0.1:8545)");
  assert.equal(logged.length, 1);

  const calls = rpc.state.calls.length;
  advance(29_999);
  assert.deepEqual(await s.read(), down);
  assert.equal(rpc.state.calls.length, calls, "no retry yet");

  rpc.state.fail = () => false;
  advance(1);
  const up = await s.read();
  assert.equal(up.error, null);
  assert.equal(up.scan?.events.length, 5);
});

test("a failed refresh keeps serving the last scan, with the error", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  const { scanner: s, advance } = scanner(rpc);
  const good = await s.read();
  rpc.state.fail = (method) => method === "eth_getBlockByNumber";
  advance(60_000);
  const stale = await s.read();
  assert.equal(stale.scan, good.scan);
  assert.match(stale.error!, /^GIWA Sepolia RPC: /);
});

test("a scan that fails midway keeps the rounds it finished and carries on from there", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_099 });
  let getLogs = 0;
  // The first round (CHUNKS_IN_FLIGHT ranges) succeeds; the second fails once.
  rpc.state.fail = (method) => method === "eth_getLogs" && ++getLogs === CHUNKS_IN_FLIGHT + 1;
  const { scanner: s, advance } = scanner(rpc);
  const failed = await s.read();
  assert.equal(failed.scan, null);
  const scanned = rpc.state.ranges.length;

  advance(30_000);
  const done = await s.read();
  assert.equal(done.error, null);
  const resumed = rpc.state.ranges.slice(scanned).filter(([from]) => from < 1_000 + CHUNKS_IN_FLIGHT * 10);
  assert.deepEqual(resumed, [], "the first round is not scanned again");
  assert.equal(done.scan?.scannedToBlock, 1_099);
  assert.equal(done.scan?.events.length, 5, "nothing counted twice");
});

test("a slow first scan: read() answers after waitMs with its progress; the scan finishes in the background", async () => {
  const rpc = chain({ logs: fixtureLogs(), safe: 1_025 });
  let open!: () => void;
  rpc.state.gates.set("eth_getLogs", new Promise<void>((resolve) => (open = resolve)));
  const { scanner: s } = scanner(rpc, { waitMs: 20 });
  const pending = await s.read();
  assert.equal(pending.scan, null);
  assert.equal(pending.error, "The first scan of GIWA Sepolia is still running (0 of 26 blocks); refresh in a moment.");

  open();
  const done = await s.read();
  assert.equal(done.error, null);
  assert.equal(done.scan?.events.length, 5);
  assert.equal(rpc.state.ranges.length, 3, "the second read joined the running scan");
});

test("an RPC that hangs before naming its head: read() still answers after waitMs", async () => {
  const rpc = chain({ logs: [], safe: 1_005 });
  let open!: () => void;
  rpc.state.gates.set("eth_getBlockByNumber", new Promise<void>((resolve) => (open = resolve)));
  const { scanner: s } = scanner(rpc, { waitMs: 20 });
  assert.deepEqual(await s.read(), { scan: null, error: "Waiting for the GIWA Sepolia RPC; refresh in a moment." });
  open();
  assert.equal((await s.read()).error, null);
});

test("describeRpcError keeps one short line: viem's summary and the cause", () => {
  assert.equal(describeRpcError(new Error("boom\nstack")), "GIWA Sepolia RPC: boom");
  assert.equal(
    describeRpcError(
      Object.assign(new Error("long\nrequest body"), {
        shortMessage: "RPC Request failed.",
        details: "block range greater than 10000 max",
      }),
    ),
    "GIWA Sepolia RPC: RPC Request failed. (block range greater than 10000 max)",
  );
  assert.equal(
    describeRpcError(
      Object.assign(new Error("x"), { shortMessage: "HTTP request failed.", details: "HTTP request failed." }),
    ),
    "GIWA Sepolia RPC: HTTP request failed.",
  );
  assert.equal(describeRpcError("x".repeat(500)).length, "GIWA Sepolia RPC: ".length + 200);
});

test("mergeExcluded lowercases, merges sources per address and drops the zero address", () => {
  assert.deepEqual(
    mergeExcluded([
      { address: "0xABCDEF0000000000000000000000000000000001", source: "one" },
      { address: ZERO, source: "unset" },
      { address: "0xabcdef0000000000000000000000000000000001", source: "two" },
      { address: "0xabcdef0000000000000000000000000000000001", source: "one" },
    ]),
    [{ address: "0xabcdef0000000000000000000000000000000001", sources: ["one", "two"] }],
  );
});

test("the default scanner covers the committed deployment from its deploy block, without calling the RPC", () => {
  const deployment = {
    chainId: 91342,
    contracts: ADDRESSES,
    treasury: "0x00000000000000000000000000000000000000D1",
    timestamp: 0,
  } as const;
  const s = createDefaultActivityScanner({ RPC_URL: "http://127.0.0.1:1" }, deployment);
  assert.ok(s);
  assert.equal(s.chainId, 91342);
  assert.deepEqual(
    s.contracts.map((c) => [c.name, c.address, c.deployBlock, c.userEvents.length > 0]),
    [
      ["Marketplace", MARKETPLACE, DEPLOY_BLOCK, true],
      ["SkillCollection", COLLECTION, DEPLOY_BLOCK, true],
      ["SkillFactory", ADDRESSES.SkillFactory, DEPLOY_BLOCK, false],
      ["SkillRegistry", ADDRESSES.SkillRegistry, DEPLOY_BLOCK, false],
    ],
  );
  assert.deepEqual(
    s.listedExcluded.map((e) => e.address),
    [DEPLOYER, TREASURY],
  );
  assert.equal(createDefaultActivityScanner({}, null), undefined);
});

test("env names staging's own deployment only when all five addresses are set", () => {
  const env = {
    REGISTRY_ADDRESS: ADDRESSES.SkillRegistry,
    COLLECTION_ADDRESS: COLLECTION,
    MARKETPLACE_ADDRESS: MARKETPLACE,
    FACTORY_ADDRESS: ADDRESSES.SkillFactory,
    TREASURY_ADDRESS: TREASURY,
  };
  assert.deepEqual(envDeployment(env), { chainId: 91342, contracts: ADDRESSES, treasury: TREASURY, timestamp: 0 });
  assert.equal(
    createDefaultActivityScanner(env)?.contracts.find((c) => c.name === "Marketplace")?.address,
    MARKETPLACE,
  );
  // The game server only needs REGISTRY + COLLECTION; that alone must not move the Metrics scan.
  assert.equal(envDeployment({ REGISTRY_ADDRESS: ADDRESSES.SkillRegistry, COLLECTION_ADDRESS: COLLECTION }), null);
  assert.equal(envDeployment({ ...env, TREASURY_ADDRESS: "" }), null);
});
