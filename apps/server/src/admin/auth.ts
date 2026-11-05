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
/** Open challenges kept at once for wallets without a role; the nonce route is public, so the oldest is evicted past this. */
const MAX_OPEN_CHALLENGES = 1024;
/**
 * Open challenges per wallet that holds a role and requesting client; past
 * this that pair's own oldest goes. Keyed by client too, so requests made in a
 * staff wallet's name from elsewhere can't evict the staff member's own.
 */
const MAX_OPEN_PER_STAFF_WALLET = 8;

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
  /** The requesting client's address (staff challenges only). */
  readonly requester: string;
}

export interface AdminChallenges {
  /**
   * The message for `address` to sign; `origin` must already be allowlisted.
   * `staff`: the wallet holds a back office role. Its challenges are kept
   * apart, so a flood of requests for other addresses can't evict them, and
   * capped per `requester` (the client's address), so another client can't either.
   */
  issue(address: string, origin: string, staff?: boolean, requester?: string): string;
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
  const staffOpen = new Map<string, OpenChallenge>();

  function sweep(at: number): void {
    for (const map of [open, staffOpen]) {
      for (const [nonce, challenge] of map) if (challenge.expiresAt <= at) map.delete(nonce);
    }
  }

  return {
    issue(rawAddress, origin, staff = false, requester = "") {
      const at = now();
      sweep(at);
      const address = getAddress(requireWallet(rawAddress, "address"));
      // Map iteration is insertion order: the first key is the oldest.
      if (!staff && open.size >= MAX_OPEN_CHALLENGES) open.delete(open.keys().next().value!);
      if (staff) {
        const own = [...staffOpen].filter(
          ([, challenge]) => challenge.address === address && challenge.requester === requester,
        );
        if (own.length >= MAX_OPEN_PER_STAFF_WALLET) staffOpen.delete(own[0]![0]);
      }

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
      (staff ? staffOpen : open).set(nonce, { ...challenge, message, expiresAt: at + ttlMs, requester });
      return message;
    },

    async verify(message, signature) {
      // Regex-based: unparseable text just yields no fields.
      const fields = parseSiweMessage(message);
      const nonce = fields.nonce;
      const challenge = nonce === undefined ? undefined : (staffOpen.get(nonce) ?? open.get(nonce));
      if (nonce === undefined || !challenge) {
        throw unauthorized("No open sign-in request for this message - request a new one", "WALLET_NONCE_MISSING");
      }
      // Single-use from the first attempt on, whatever its outcome.
      staffOpen.delete(nonce);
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
