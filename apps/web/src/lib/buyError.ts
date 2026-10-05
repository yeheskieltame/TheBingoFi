import { marketplaceAbi } from "@thebingofi/chain";
import { decodeErrorResult, type Hex } from "viem";

/** A buy-flow failure, reduced to what the player can act on (copy: `market.buyErrors`). */
export type BuyErrorKind =
  | "rejected"
  | "wrongChain"
  | "insufficientFunds"
  | "soldOut"
  | "priceChanged"
  | "saleClosed"
  | "walletLimit"
  | "expired"
  | "network"
  | "unknown";

/** Marketplace custom errors (contracts/src/Marketplace.sol) the player can hit. */
const REVERT_KINDS: ReadonlyMap<string, BuyErrorKind> = new Map([
  ["SoldOut", "soldOut"],
  ["PriceAboveMax", "priceChanged"],
  ["InsufficientPayment", "priceChanged"],
  ["SaleClosed", "saleClosed"],
  ["SaleNotFound", "saleClosed"],
  ["SkillInactive", "saleClosed"],
  ["WalletLimitExceeded", "walletLimit"],
  ["Expired", "expired"],
]);

const WRONG_CHAIN_NAMES = new Set(["ChainMismatchError", "ChainNotConfiguredError", "ConnectorChainMismatchError"]);

const NETWORK_NAMES = new Set([
  "HttpRequestError",
  "TimeoutError",
  "WebSocketRequestError",
  "InternalRpcError",
  "LimitExceededRpcError",
  "ResourceUnavailableRpcError",
]);

type ErrorNode = Readonly<Record<string, unknown>>;

/** The error and its `cause` chain (viem and wagmi nest the useful part deep). */
function causeChain(error: unknown): ErrorNode[] {
  const nodes: ErrorNode[] = [];
  let cursor = error;
  while (typeof cursor === "object" && cursor !== null && !nodes.includes(cursor as ErrorNode) && nodes.length < 16) {
    nodes.push(cursor as ErrorNode);
    cursor = (cursor as ErrorNode).cause;
  }
  return nodes;
}

function stringField(node: ErrorNode, key: string): string {
  const value = node[key];
  return typeof value === "string" ? value : "";
}

/** The custom error name: viem's decoded `data.errorName`, or raw revert data decoded with the Marketplace ABI. */
function revertName(node: ErrorNode): string | undefined {
  const data = node.data;
  if (typeof data === "object" && data !== null) {
    const name = (data as ErrorNode).errorName;
    if (typeof name === "string") return name;
  }
  const raw = stringField(node, "raw") || (typeof data === "string" ? data : "");
  if (!raw.startsWith("0x") || raw.length < 10) return undefined;
  try {
    return decodeErrorResult({ abi: marketplaceAbi, data: raw as Hex }).errorName;
  } catch {
    return undefined;
  }
}

/** Classifies a wallet/RPC/contract failure from the buy flow. */
export function buyErrorKind(error: unknown): BuyErrorKind {
  const nodes = causeChain(error);
  const names = nodes.map((node) => stringField(node, "name"));
  const text = nodes.map((node) => `${stringField(node, "shortMessage")}\n${stringField(node, "message")}`).join("\n");

  if (nodes.some((node) => node.code === 4001) || names.includes("UserRejectedRequestError")) return "rejected";
  if (/user (rejected|denied|cancel)/i.test(text)) return "rejected";
  if (names.some((name) => WRONG_CHAIN_NAMES.has(name))) return "wrongChain";
  for (const node of nodes) {
    const kind = REVERT_KINDS.get(revertName(node) ?? "");
    if (kind) return kind;
  }
  if (names.includes("InsufficientFundsError")) return "insufficientFunds";
  if (/insufficient funds|exceeds transaction sender account balance/i.test(text)) return "insufficientFunds";
  if (names.some((name) => NETWORK_NAMES.has(name))) return "network";
  return "unknown";
}
