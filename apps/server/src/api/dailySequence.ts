/**
 * The Daily Challenge call order, generated server-side only: a Fisher-Yates
 * shuffle driven by HMAC-SHA256(DAILY_SALT, "<date>:<counter>"). Without the
 * salt nobody can compute a day's sequence offline, and unlike a 32-bit PRNG
 * a few leaked calls give no foothold for brute-forcing the rest.
 */
import { createHmac } from "node:crypto";

import { MAX_NUMBER, MIN_NUMBER } from "@thebingofi/engine";

const DEV_DAILY_SALT = "thebingofi-dev-daily-salt";
/** `openssl rand -hex 32` yields 64 chars; anything under 32 is too guessable to protect the sequence. */
const MIN_PRODUCTION_SALT_LENGTH = 32;

let warnedDevSalt = false;

/**
 * DAILY_SALT from `env`. Unset is fine in dev/tests (a fixed, public dev salt
 * plus one warning), but in production it throws, so the server refuses to boot.
 */
export function resolveDailySalt(env: NodeJS.ProcessEnv = process.env): string {
  const salt = env.DAILY_SALT ?? "";
  if (env.NODE_ENV === "production" && salt.length < MIN_PRODUCTION_SALT_LENGTH) {
    throw new Error(`DAILY_SALT must be set (at least ${MIN_PRODUCTION_SALT_LENGTH} chars) when NODE_ENV=production`);
  }
  if (salt.length > 0) return salt;
  if (!warnedDevSalt) {
    warnedDevSalt = true;
    console.warn("[daily] DAILY_SALT is unset - using the fixed dev salt; daily sequences are predictable.");
  }
  return DEV_DAILY_SALT;
}

/** An endless stream of uint32s: 8 per HMAC block, the counter bumped per block. */
function hmacUint32Stream(salt: string, dateISO: string): () => number {
  let counter = 0;
  let block = Buffer.alloc(0);
  let offset = 0;
  return () => {
    if (offset >= block.length) {
      block = createHmac("sha256", salt).update(`${dateISO}:${counter++}`).digest();
      offset = 0;
    }
    const value = block.readUInt32BE(offset);
    offset += 4;
    return value;
  };
}

/** Uniform in [0, n): rejection sampling, so no index is favored by modulo bias. */
function uniformBelow(draw: () => number, n: number): number {
  const limit = 2 ** 32 - (2 ** 32 % n);
  for (;;) {
    const value = draw();
    if (value < limit) return value % n;
  }
}

/** The 1-25 call order for `dateISO` under `salt` - same inputs, same sequence. */
export function dailyCallSequence(salt: string, dateISO: string): number[] {
  const draw = hmacUint32Stream(salt, dateISO);
  const sequence = Array.from({ length: MAX_NUMBER - MIN_NUMBER + 1 }, (_, i) => MIN_NUMBER + i);
  for (let i = sequence.length - 1; i > 0; i--) {
    const j = uniformBelow(draw, i + 1);
    [sequence[i], sequence[j]] = [sequence[j]!, sequence[i]!];
  }
  return sequence;
}
