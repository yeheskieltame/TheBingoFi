/**
 * Public origins. `next.config.ts` guarantees both are set for production
 * builds; the fallbacks only serve `next dev` and `node --test`.
 */
export const APP_URL: string = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
export const SITE_URL: string = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002";
