# @thebingofi/config

Shared presets. Reference files by path — this package deliberately has no `exports` map.

| Use | Reference |
| --- | --- |
| Node package / server | `"extends": "@thebingofi/config/tsconfig/node.json"` |
| Next.js app | `"extends": "@thebingofi/config/tsconfig/nextjs.json"` |
| React library (`packages/ui`) | `"extends": "@thebingofi/config/tsconfig/react-library.json"` |
| ESLint, Node | `import { nodeConfig } from "@thebingofi/config/eslint/node.js"` |
| ESLint, Next.js | `import { nextConfig } from "@thebingofi/config/eslint/next.js"` |
| ESLint, React library (packages/ui, packages/i18n) | `import { reactLibraryConfig } from "@thebingofi/config/eslint/react-library.js"` |
| Prettier | root `prettier.config.js` re-exports `prettier.config.js` from here |

Every preset enforces `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly` (so packages can be
flipped from source exports to compiled output without code changes), and `verbatimModuleSyntax`.
The ESLint presets carry the dependency-boundary rules from the design spec §4.2.
