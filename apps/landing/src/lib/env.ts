/**
 * Public origins. `next.config.ts` guarantees both are set for production
 * builds; the fallbacks only serve `next dev` and `node --test`.
 */

/** Drops one trailing slash so a pasted `https://example.com/` never joins into `//en`. */
export function normalizeOrigin(value: string): string {
  return value.replace(/\/$/, "");
}

export const APP_URL: string = normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000");
export const SITE_URL: string = normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002");
