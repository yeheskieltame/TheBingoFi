import { reactLibraryConfig } from "@thebingofi/config/eslint/react-library.js";

export default [
  ...reactLibraryConfig,
  {
    // Wildcard ambient module declarations (`declare module "*.webp"`) only
    // resolve when this file has no top-level import/export - adding a
    // top-level `import type` to satisfy consistent-type-imports would turn
    // it into a module and silently break the "*.webp"/"*.svg" wildcard
    // matching for every consumer. The inline `import(...)` type query is
    // required here.
    files: ["src/images.d.ts"],
    rules: {
      "@typescript-eslint/consistent-type-imports": "off",
    },
  },
];
