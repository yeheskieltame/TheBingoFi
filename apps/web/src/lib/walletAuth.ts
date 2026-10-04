/**
 * The wallet proof behind both wallet flows - `wallet:link` (hooks/useRoom.ts)
 * and `wallet:login` (components/SessionProvider.tsx): ask the server for a
 * Sign-In with Ethereum challenge for this address and purpose, then sign
 * the returned message verbatim. The client never builds or edits the
 * message; the server checks it byte for byte (server/API.md "Wallet link").
 */
import type { ErrorCode, WalletPurpose } from "@thebingofi/protocol";

import type { AppSocket } from "./socket.ts";

export type WalletProof =
  | { readonly ok: true; readonly message: string; readonly signature: string }
  /** The server refused to issue a challenge - `code` is the stable reason. */
  | { readonly ok: false; readonly stage: "challenge"; readonly error: string; readonly code?: ErrorCode }
  /** The wallet rejected or failed the signature prompt. */
  | { readonly ok: false; readonly stage: "sign"; readonly error: string };

/** Never rejects: every failure resolves to a `WalletProof` with `ok: false`. */
export function proveWallet(
  socket: Pick<AppSocket, "emit">,
  address: string,
  purpose: WalletPurpose,
  signMessage: (message: string) => Promise<string>,
): Promise<WalletProof> {
  return new Promise((resolve) => {
    socket.emit("wallet:nonce", { address, purpose }, (res) => {
      if (!res.ok) {
        resolve({ ok: false, stage: "challenge", error: res.error, code: res.code });
        return;
      }
      signMessage(res.message).then(
        (signature) => resolve({ ok: true, message: res.message, signature }),
        (err: unknown) =>
          resolve({ ok: false, stage: "sign", error: err instanceof Error ? err.message : "Wallet signature failed" }),
      );
    });
  });
}
