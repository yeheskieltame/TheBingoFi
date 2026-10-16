/** Client-side form checks. They catch typos early; the server validates again. */

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

/** Upper bound on one manual BP adjustment, to catch an extra zero. */
export const MAX_BP_ADJUST = 1_000_000;

/** The server's text limits (apps/server/src/admin/validate.ts), so a form catches what the server would refuse. */
export const MAX_NICKNAME_LENGTH = 24;
export const MAX_REASON_LENGTH = 200;
export const MAX_SEASON_NAME_LENGTH = 48;
export const MAX_ANNOUNCEMENT_LENGTH = 280;
export const MAX_CLUB_NAME_LENGTH = 24;
export const MAX_CLUB_TAG_LENGTH = 4;

/** A signed, non-zero integer such as "+50", "-20" or "75". */
export function parseBpDelta(input: string): Parsed<number> {
  const s = input.trim();
  if (!/^[+-]?\d+$/.test(s)) return { ok: false, error: "Enter a whole number, e.g. +50 or -20." };
  const value = Number(s);
  if (value === 0) return { ok: false, error: "The adjustment can't be zero." };
  if (Math.abs(value) > MAX_BP_ADJUST)
    return { ok: false, error: `At most ${MAX_BP_ADJUST.toLocaleString("en-US")} per adjustment.` };
  return { ok: true, value };
}

/** Trimmed text that must not be empty. */
export function requiredText(input: string, label: string, maxLength = 500): Parsed<string> {
  const value = input.trim();
  if (value === "") return { ok: false, error: `${label} is required.` };
  if (value.length > maxLength) return { ok: false, error: `${label} is too long (max ${maxLength}).` };
  return { ok: true, value };
}

export function isWalletAddress(input: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(input.trim());
}

export function isAccountId(input: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.trim());
}

/** The server's exclusion label limit (apps/server/src/admin/validate.ts). */
export const MAX_EXCLUSION_LABEL_LENGTH = 64;

/** One exclusion key typed by hand: a wallet or an account id, lowercased like the server stores it. */
export function parseExclusionKey(input: string): Parsed<{ wallet: string } | { accountId: string }> {
  const value = input.trim().toLowerCase();
  if (isWalletAddress(value)) return { ok: true, value: { wallet: value } };
  if (isAccountId(value)) return { ok: true, value: { accountId: value } };
  return { ok: false, error: "Enter a 0x wallet address (40 hex characters) or an account id (UUID)." };
}

/** Season ids are short slugs such as "S2" (the server's rule: 1-16 of A-Z, a-z, 0-9, _ or -). */
export function parseSeasonId(input: string, existing: readonly string[]): Parsed<string> {
  const value = input.trim();
  if (!/^[A-Za-z0-9_-]{1,16}$/.test(value)) {
    return { ok: false, error: "Use 1-16 letters, digits, dashes or underscores." };
  }
  if (existing.some((id) => id.toLowerCase() === value.toLowerCase())) {
    return { ok: false, error: `Season ${value} already exists.` };
  }
  return { ok: true, value };
}

/** "S<n+1>" after the highest "S<n>" id; "S1" when there is none. */
export function suggestNextSeasonId(ids: readonly string[]): string {
  let max = 0;
  for (const id of ids) {
    const m = /^S(\d+)$/i.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `S${max + 1}`;
}
