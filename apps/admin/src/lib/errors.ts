/** One operator-facing line for any thrown error. */

import type { ErrorCode } from "@thebingofi/protocol";

import { AdminApiError } from "./api.ts";

const HINTS: Partial<Record<ErrorCode, string>> = {
  UNAUTHORIZED: "Not signed in, or the session expired.",
  FORBIDDEN: "Your role does not allow this.",
  NOT_FOUND: "Not found.",
  RATE_LIMITED: "Too many requests. Wait a moment and retry.",
  WALLET_SIGNATURE_INVALID: "The signature did not verify.",
  WALLET_NONCE_MISSING: "No pending sign-in for this wallet. Start again.",
  WALLET_NONCE_EXPIRED: "The sign-in message expired. Start again.",
};

export function errorMessage(err: unknown): string {
  if (err instanceof AdminApiError) {
    if (err.status === 0) return `Server unreachable: ${err.message}`;
    return `${HINTS[err.code] ?? err.message} [${err.code}]`;
  }
  if (err instanceof Error) {
    // viem/wagmi wallet rejections.
    if (err.name === "UserRejectedRequestError" || /user (rejected|denied)/i.test(err.message)) {
      return "The request was rejected in the wallet.";
    }
    return err.message.split("\n")[0] ?? err.message;
  }
  return "Unknown error.";
}
