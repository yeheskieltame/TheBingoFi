/**
 * Back office sign-in: an EIP-4361 challenge per request (built like
 * ../identity/siwe.ts's, with its own statement), single-use and short-lived,
 * then a bearer session token whose sha256 lives in admin_sessions.
 * Owners come from ADMIN_WALLETS; admins and viewers from the admins table.
 */
import { createHash, randomBytes } from "node:crypto";
import { getAddress, type Hex } from "viem";
import { createSiweMessage, generateSiweNonce, parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { giwaSepolia } from "@thebingofi/chain";
import type { AdminRole } from "@thebingofi/protocol";

import { SIWE_TTL_MS, type SignatureVerifier } from "../identity/siwe.ts";
import { AdminHttpError, requireWallet } from "./validate.ts";

export const ADMIN_SIWE_STATEMENT = "Sign in to the TheBingoFi back office.";
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** Open challenges kept at once; the nonce route is public, so the oldest is evicted past this. */
const MAX_OPEN_CHALLENGES = 1024;

const ROLE_RANK: Readonly<Record<AdminRole, number>> = { viewer: 0, admin: 1, owner: 2 };

export function hasRole(actual: AdminRole, required: AdminRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

/** ADMIN_WALLETS: comma-separated, case-insensitive. Throws at boot on a malformed entry. */
export function parseAdminWallets(raw: string | undefined): ReadonlySet<string> {
  const wallets = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      try {
        return requireWallet(entry);
      } catch {
        throw new Error(`ADMIN_WALLETS entry "${entry}" is not a 0x-prefixed 20-byte hex address`);
      }
    });
  return new Set(wallets);
}

/** 32 random bytes, base64url. Only its hash is stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

interface OpenChallenge {
  readonly message: string;
  readonly address: `0x${string}`;
  readonly domain: string;
  readonly scheme: string | undefined;
  readonly uri: string;
  readonly expiresAt: number;
}

export interface AdminChallenges {
  /** The message for `address` to sign; `origin` must already be allowlisted. */
  issue(address: string, origin: string): string;
  /** Consumes the challenge `message` carries and checks every field and the signature; resolves to the lowercased wallet. */
  verify(message: string, signature: Hex): Promise<string>;
}

function unauthorized(
  message: string,
  code: "WALLET_NONCE_MISSING" | "WALLET_NONCE_EXPIRED" | "WALLET_SIGNATURE_INVALID",
) {
  return new AdminHttpError(401, message, code);
}

export function createAdminChallenges(
  verifier: () => SignatureVerifier,
  opts: { readonly ttlMs?: number; readonly now?: () => number } = {},
): AdminChallenges {
  const ttlMs = opts.ttlMs ?? SIWE_TTL_MS;
  const now = opts.now ?? Date.now;
  const open = new Map<string, OpenChallenge>();

  function sweep(at: number): void {
    for (const [nonce, challenge] of open) if (challenge.expiresAt <= at) open.delete(nonce);
  }

  return {
    issue(rawAddress, origin) {
      const at = now();
      sweep(at);
      // Map iteration is insertion order: the first key is the oldest.
      if (open.size >= MAX_OPEN_CHALLENGES) open.delete(open.keys().next().value!);

      const address = getAddress(requireWallet(rawAddress, "address"));
      const url = new URL(origin);
      const nonce = generateSiweNonce();
      const challenge = {
        address,
        domain: url.host,
        scheme: url.protocol === "https:" ? undefined : url.protocol.slice(0, -1),
        uri: url.origin,
      };
      const message = createSiweMessage({
        ...challenge,
        nonce,
        chainId: giwaSepolia.id,
        statement: ADMIN_SIWE_STATEMENT,
        version: "1",
        issuedAt: new Date(at),
        expirationTime: new Date(at + ttlMs),
      });
      open.set(nonce, { ...challenge, message, expiresAt: at + ttlMs });
      return message;
    },

    async verify(message, signature) {
      // Regex-based: unparseable text just yields no fields.
      const fields = parseSiweMessage(message);
      const nonce = fields.nonce;
      const challenge = nonce === undefined ? undefined : open.get(nonce);
      if (nonce === undefined || !challenge) {
        throw unauthorized("No open sign-in request for this message - request a new one", "WALLET_NONCE_MISSING");
      }
      // Single-use from the first attempt on, whatever its outcome.
      open.delete(nonce);

      const at = now();
      if (at >= challenge.expiresAt) {
        throw unauthorized("Sign-in request expired - request a new one", "WALLET_NONCE_EXPIRED");
      }
      const matches =
        message === challenge.message &&
        validateSiweMessage({
          message: fields,
          address: challenge.address,
          domain: challenge.domain,
          nonce,
          time: new Date(at),
        }) &&
        fields.scheme === challenge.scheme &&
        fields.uri === challenge.uri &&
        fields.chainId === giwaSepolia.id &&
        fields.version === "1" &&
        fields.statement === ADMIN_SIWE_STATEMENT &&
        fields.expirationTime !== undefined;
      if (!matches) {
        throw unauthorized("Signed message does not match the issued sign-in request", "WALLET_SIGNATURE_INVALID");
      }

      // viem throws on a malformed signature or an RPC failure (contract
      // wallets); either way it did not verify.
      const valid = await verifier()
        .verifyMessage({ address: challenge.address, message, signature, mode: "eoa" })
        .catch((err: unknown) => {
          console.error("[admin] verifyMessage threw:", err);
          return false;
        });
      if (!valid) throw unauthorized("Signature does not match the address in the message", "WALLET_SIGNATURE_INVALID");
      return challenge.address.toLowerCase();
    },
  };
}
