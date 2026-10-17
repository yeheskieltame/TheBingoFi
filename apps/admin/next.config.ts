import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@thebingofi/protocol", "@thebingofi/chain", "@thebingofi/ui"],
  turbopack: {
    // Monorepo root, so module resolution covers packages/*.
    root: path.join(__dirname, "../.."),
  },
};

export default nextConfig;
