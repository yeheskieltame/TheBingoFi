import assert from "node:assert/strict";
import { test } from "node:test";

import { giwaSepolia, marketplaceAbi } from "@thebingofi/chain";
import {
  BaseError,
  ChainMismatchError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  HttpRequestError,
  InsufficientFundsError,
  InternalRpcError,
  UserRejectedRequestError,
} from "viem";

import { buyErrorKind } from "./buyError.ts";

/** How writeContract surfaces an inner failure: wrapped one level deep, like viem's *ExecutionError. */
const wrapped = (cause: Error) => new BaseError("Transaction failed.", { cause });

function revert(errorName: "SoldOut" | "InsufficientPayment" | "SaleInactive" | "SaleNotFound") {
  const args = {
    SoldOut: [1n, 2n, 0n],
    InsufficientPayment: [2n, 1n],
    SaleInactive: [1n],
    SaleNotFound: [1n],
  }[errorName];
  return encodeErrorResult({ abi: marketplaceAbi, errorName, args } as Parameters<typeof encodeErrorResult>[0]);
}

const reverted = (data: `0x${string}`) =>
  wrapped(new ContractFunctionRevertedError({ abi: marketplaceAbi, data, functionName: "buy" }));

test("buyErrorKind: a rejected wallet prompt", () => {
  assert.equal(buyErrorKind(wrapped(new UserRejectedRequestError(new Error("denied")))), "rejected");
  assert.equal(
    buyErrorKind({ code: 4001, message: "MetaMask Tx Signature: User denied transaction signature." }),
    "rejected",
  );
  assert.equal(buyErrorKind(new Error("User rejected the request.")), "rejected");
});

test("buyErrorKind: the wallet is on another chain", () => {
  const mismatch = new ChainMismatchError({ chain: giwaSepolia, currentChainId: 1 });
  assert.equal(buyErrorKind(wrapped(mismatch)), "wrongChain");
});

test("buyErrorKind: Marketplace custom errors decoded by viem", () => {
  assert.equal(buyErrorKind(reverted(revert("SoldOut"))), "soldOut");
  assert.equal(buyErrorKind(reverted(revert("InsufficientPayment"))), "priceChanged");
  assert.equal(buyErrorKind(reverted(revert("SaleInactive"))), "saleClosed");
  assert.equal(buyErrorKind(reverted(revert("SaleNotFound"))), "saleClosed");
});

test("buyErrorKind: raw revert data (a reverted receipt's replayed call) is decoded with the Marketplace ABI", () => {
  const callError = { name: "CallExecutionError", cause: { name: "RawContractError", data: revert("SoldOut") } };
  assert.equal(buyErrorKind(callError), "soldOut");
  assert.equal(buyErrorKind({ name: "RawContractError", data: "0xdeadbeef" }), "unknown");
});

test("buyErrorKind: not enough ETH for value + gas", () => {
  assert.equal(buyErrorKind(wrapped(new InsufficientFundsError())), "insufficientFunds");
  assert.equal(buyErrorKind(new Error("insufficient funds for gas * price + value")), "insufficientFunds");
});

test("buyErrorKind: RPC and transport failures", () => {
  const http = new HttpRequestError({
    url: giwaSepolia.rpcUrls.default.http[0],
    status: 500,
    details: "Internal server error",
  });
  assert.equal(buyErrorKind(wrapped(http)), "network");
  assert.equal(buyErrorKind(wrapped(new InternalRpcError(new Error("Internal JSON-RPC error.")))), "network");
});

test("buyErrorKind: a rejection outranks the transport error that wraps it", () => {
  const nested = new InternalRpcError(new UserRejectedRequestError(new Error("denied")));
  assert.equal(buyErrorKind(nested), "rejected");
});

test("buyErrorKind: anything else is unknown, including non-errors and cyclic causes", () => {
  assert.equal(buyErrorKind(new Error("Internal server error")), "unknown");
  assert.equal(buyErrorKind(undefined), "unknown");
  assert.equal(buyErrorKind("boom"), "unknown");
  const cyclic: { name: string; cause?: unknown } = { name: "LoopError" };
  cyclic.cause = cyclic;
  assert.equal(buyErrorKind(cyclic), "unknown");
});
