/**
 * EIP-4361 (Sign-In with Ethereum) challenges behind wallet:link and
 * wallet:login. The server builds the whole message - domain from the
 * allowlisted Origin, GIWA Sepolia chain id, the claimed address, a nonce,
 * an expiry and a statement that differs per purpose - and the client signs
 * it verbatim. A challenge is single-use, expires, and only verifies for the
 * owner (the socket, or its account) and event it was issued for. Signatures are checked through a
 * public client so ERC-1271/6492 smart-contract wallets work too.
 */
import type { Address, Hex } from "viem";
import { createSiweMessage, generateSiweNonce, parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { giwaSepolia } from "@thebingofi/chain";
import type { WalletPurpose } from "@thebingofi/protocol";

import { serverError } from "../errors.ts";

export const SIWE_TTL_MS = 5 * 60 * 1000;
/** Open challenges one owner may hold; issuing past this evicts its oldest. */
const MAX_OPEN_PER_OWNER = 4;

export const SIWE_STATEMENTS: Readonly<Record<WalletPurpose, string>> = {
  link: "Link this wallet to your TheBingoFi account.",
  login: "Sign in to TheBingoFi with this wallet.",
};

/** The slice of a viem PublicClient used to verify signatures - injectable so tests never hit an RPC. */
export interface SignatureVerifier {
  verifyMessage(args: { address: Address; message: string; signature: Hex; mode: "eoa" }): Promise<boolean>;
}

/** What the server issued, i.e. what a signed message must match field by field. */
export interface IssuedChallenge {
  readonly purpose: WalletPurpose;
  readonly address: Address;
  readonly domain: string;
  /** Only set for a non-https origin (local dev) - https is the EIP-4361 default. */
  readonly scheme: string | undefined;
  readonly uri: string;
  readonly nonce: string;
}

/** Every field of `message` checked against the issued challenge at time `now`. */
export function matchesChallenge(message: string, issued: IssuedChallenge, now: Date): boolean {
  const fields = parseSiweMessage(message);
  return (
    validateSiweMessage({
      message: fields,
      address: issued.address,
      domain: issued.domain,
      nonce: issued.nonce,
      time: now,
    }) &&
    fields.scheme === issued.scheme &&
    fields.uri === issued.uri &&
    fields.chainId === giwaSepolia.id &&
    fields.version === "1" &&
    fields.statement === SIWE_STATEMENTS[issued.purpose] &&
    fields.expirationTime !== undefined
  );
}

interface OpenChallenge extends IssuedChallenge {
  readonly owner: string;
  readonly message: string;
  readonly expiresAt: number;
}

export interface SiweChallenges {
  /** Builds and stores a challenge for `owner` (a socket or account key). `origin` must already be allowlisted. */
  issue(args: { owner: string; purpose: WalletPurpose; address: Address; origin: string }): {
    nonce: string;
    message: string;
  };
  /** Consumes the challenge `message` carries (issued to any of `owner`) and verifies its signature; resolves to the lowercased address. */
  verify(args: {
    owner: string | readonly string[];
    purpose: WalletPurpose;
    message: string;
    signature: Hex;
  }): Promise<string>;
  /** Forgets every challenge `owner` still holds (its socket is gone). */
  drop(owner: string): void;
}

export function createSiweChallenges(
  verifier: SignatureVerifier,
  opts: { readonly ttlMs?: number; readonly now?: () => number } = {},
): SiweChallenges {
  const ttlMs = opts.ttlMs ?? SIWE_TTL_MS;
  const now = opts.now ?? Date.now;
  const open = new Map<string, OpenChallenge>();

  // An expired challenge is kept for another TTL, so using it says WALLET_NONCE_EXPIRED, not _MISSING.
  function sweep(at: number): void {
    for (const [nonce, challenge] of open) if (challenge.expiresAt + ttlMs <= at) open.delete(nonce);
  }

  return {
    issue({ owner, purpose, address, origin }) {
      const at = now();
      sweep(at);
      const owned = [...open.values()].filter((challenge) => challenge.owner === owner);
      if (owned.length >= MAX_OPEN_PER_OWNER) open.delete(owned[0]!.nonce);

      const url = new URL(origin);
      const nonce = generateSiweNonce();
      const issued: IssuedChallenge = {
        purpose,
        address,
        domain: url.host,
        scheme: url.protocol === "https:" ? undefined : url.protocol.slice(0, -1),
        uri: url.origin,
        nonce,
      };
      const message = createSiweMessage({
        address,
        domain: issued.domain,
        scheme: issued.scheme,
        uri: issued.uri,
        nonce,
        chainId: giwaSepolia.id,
        statement: SIWE_STATEMENTS[purpose],
        version: "1",
        issuedAt: new Date(at),
        expirationTime: new Date(at + ttlMs),
      });
      open.set(nonce, { ...issued, owner, message, expiresAt: at + ttlMs });
      return { nonce, message };
    },

    async verify({ owner, purpose, message, signature }) {
      const nonce = parseSiweMessage(message).nonce;
      const challenge = nonce === undefined ? undefined : open.get(nonce);
      if (!challenge || ![owner].flat().includes(challenge.owner)) {
        throw serverError("WALLET_NONCE_MISSING", "No open sign-in request for this message - call wallet:nonce first");
      }
      // Single-use from the first attempt on, whatever its outcome.
      open.delete(challenge.nonce);

      const at = now();
      if (at >= challenge.expiresAt) {
        throw serverError("WALLET_NONCE_EXPIRED", "Sign-in request expired - call wallet:nonce again");
      }
      if (
        message !== challenge.message ||
        purpose !== challenge.purpose ||
        !matchesChallenge(message, challenge, new Date(at))
      ) {
        throw serverError("WALLET_SIGNATURE_INVALID", "Signed message does not match the issued sign-in request");
      }

      // viem throws (rather than answering false) on a malformed signature or
      // an RPC failure on the contract-wallet path; to a caller both mean
      // "did not verify". Logged so a real outage is visible.
      const valid = await verifier
        .verifyMessage({ address: challenge.address, message, signature, mode: "eoa" })
        .catch((err: unknown) => {
          console.error("[siwe] verifyMessage threw:", err);
          return false;
        });
      if (!valid) throw serverError("WALLET_SIGNATURE_INVALID", "Signature does not match the address in the message");
      return challenge.address.toLowerCase();
    },

    drop(owner) {
      for (const [nonce, challenge] of open) if (challenge.owner === owner) open.delete(nonce);
    },
  };
}
