import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { normalizeOrigin } from "./src/lib/env.ts";
import { VIDEO_PROXY_PATH, VIDEO_URL } from "./src/lib/hero.ts";

const DEV_APP_URL = "http://localhost:3000";
const DEV_SITE_URL = "http://localhost:3002";

/**
 * Apex-domain paths forwarded to the game app (spec §9.3): [source, app path].
 * Most map 1:1; "/plaza" points straight at the app's renamed "/clubhouse"
 * surface (one hop, instead of bouncing through the app's own 308), and
 * "/clubhouse" itself works on the apex too.
 */
const APP_PATHS = [
  ["/play", "/play"],
  ["/daily", "/daily"],
  ["/quests", "/quests"],
  ["/market", "/market"],
  ["/learn", "/learn"],
  ["/plaza", "/clubhouse"],
  ["/clubhouse", "/clubhouse"],
  ["/profile/:path*", "/profile/:path*"],
] as const;

/**
 * Production builds must know both origins; development falls back to the
 * local ports so `next dev` works without a .env file.
 */
function requireEnv(name: string, phase: string, devFallback: string): string {
  const value = process.env[name];
  if (value) return value;
  if (phase === PHASE_PRODUCTION_BUILD) {
    throw new Error(
      `${name} is required to build @thebingofi/landing (e.g. ${devFallback} locally). See DEPLOYMENT.md for production values.`,
    );
  }
  console.warn(`[landing] ${name} is not set; using ${devFallback} for development.`);
  process.env[name] = devFallback;
  return devFallback;
}

export default function config(phase: string): NextConfig {
  const appUrl = normalizeOrigin(requireEnv("NEXT_PUBLIC_APP_URL", phase, DEV_APP_URL));
  requireEnv("NEXT_PUBLIC_SITE_URL", phase, DEV_SITE_URL);

  return {
    // Workspace packages ship TypeScript source; Next compiles them.
    transpilePackages: ["@thebingofi/chain", "@thebingofi/i18n", "@thebingofi/ui"],
    turbopack: {
      // Monorepo root, so module resolution covers packages/* (spec §6).
      root: path.join(__dirname, "../.."),
    },
    async redirects() {
      return APP_PATHS.map(([source, appPath]) => ({
        source,
        destination: `${appUrl}${appPath}`,
        permanent: false,
      }));
    },
    /**
     * A same-origin route to the hero film. The `<video>` element loads the
     * CDN URL directly — a media element needs no CORS — but the frame bank
     * has to read the bytes with `fetch`. The CDN sends
     * `access-control-allow-origin: *` today, so a cross-origin fetch
     * would also work; the proxy stays for resilience — the rung that
     * survives the host tightening its headers. This bridge is temporary:
     * it goes away with the hotlinked asset itself.
     */
    async rewrites() {
      return [{ source: VIDEO_PROXY_PATH, destination: VIDEO_URL }];
    },
  };
}
