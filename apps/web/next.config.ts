import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: [
    "@thebingofi/engine",
    "@thebingofi/protocol",
    "@thebingofi/chain",
    "@thebingofi/i18n",
    "@thebingofi/ui",
  ],
  turbopack: {
    // Monorepo root, so module resolution covers packages/* (spec §6).
    root: path.join(__dirname, "../.."),
  },
  images: {
    // Skill metadata `image` URLs (server ASSET_BASE_URL) are absolute; next/image
    // needs the host allow-listed even when it is this app's own deployment.
    remotePatterns: [
      new URL("https://thebingofi.vercel.app/assets/skills/**"),
      new URL("https://app.thebingofi.xyz/assets/skills/**"),
    ],
  },
  async redirects() {
    // Wave 2 (spec §1): the social surface renamed Plaza → Clubhouse; permanent,
    // query-preserving so every previously shared /plaza link keeps working.
    return [{ source: "/plaza", destination: "/clubhouse", permanent: true }];
  },
};

export default nextConfig;
