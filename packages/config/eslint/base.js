import js from "@eslint/js";
import { createNodeResolver, flatConfigs as importX } from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

/**
 * Dependency-boundary rules shared by every workspace (spec §4.2):
 *  - no relative import may cross into another package/app directory;
 *  - no workspace may import an app package.
 */
export const boundaryRules = {
  "import-x/no-relative-packages": "error",
  "no-restricted-imports": [
    "error",
    {
      paths: [
        { name: "@thebingofi/web", message: "Apps must not import other apps (spec §4.2)." },
        { name: "@thebingofi/landing", message: "Apps must not import other apps (spec §4.2)." },
        { name: "@thebingofi/server", message: "Apps must not import other apps (spec §4.2)." },
      ],
      patterns: [
        {
          group: ["@thebingofi/web/*", "@thebingofi/landing/*", "@thebingofi/server/*"],
          message: "Apps must not import other apps (spec §4.2).",
        },
      ],
    },
  ],
};

export const baseConfig = tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  importX.recommended,
  importX.typescript,
  {
    settings: {
      "import-x/resolver-next": [createNodeResolver({ extensions: [".ts", ".tsx", ".mts", ".js", ".mjs", ".json"] })],
    },
    rules: {
      ...boundaryRules,
      // TypeScript already checks these; the plugin's versions are slow and duplicate tsc errors.
      "import-x/no-unresolved": "off",
      "import-x/named": "off",
      "import-x/namespace": "off",
      "import-x/default": "off",
      "import-x/no-named-as-default-member": "off",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/.next/**", "**/.turbo/**", "**/coverage/**"],
  },
);
