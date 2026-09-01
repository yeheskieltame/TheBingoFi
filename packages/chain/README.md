# @thebingofi/chain

Single source of truth for everything the apps need to talk to the TheBingoFi
contracts on GIWA Sepolia: the viem chain definition, the typed ABIs, and the
deployed addresses.

```ts
import { giwaSepolia, getDeployment, DEFAULT_CHAIN_ID, skillRegistryAbi } from "@thebingofi/chain";

const registry = getDeployment(DEFAULT_CHAIN_ID).contracts.SkillRegistry;
```

## What is generated

`abi/*.ts` and `deployments/*.ts` are **generated** — never hand-edit them:

```bash
./contracts/export-artifacts.sh
```

runs `forge build`, then writes one `export const <name>Abi = [...] as const` module
per contract (full viem type inference from the literal ABI) and one
`export const deployment<chainId> = {...} as const` module per committed
`contracts/deployments/<chainId>.json` (anvil's 31337 is skipped). Re-run it after
every redeploy or contract-interface change and commit the result.

## What is hand-written

- `src/chain.ts` — `giwaSepolia` (`defineChain`) and `DEFAULT_CHAIN_ID`. Per-environment
  RPC overrides belong at the call site (see `apps/web/src/lib/chain.ts`), not here.
- `src/deployments.ts` — the `Deployment` type plus `getDeployment` / `hasDeployment`.
- `src/helpers.ts` — display helpers: `truncateAddress`, `explorerAddressUrl`,
  `explorerTxUrl`, `decodeEffectType`.

## Consumers

- `apps/server/` resolves Registry/Collection addresses from the committed deployment
  when no `REGISTRY_ADDRESS`/`COLLECTION_ADDRESS` env vars are set, and reads the
  chain with `skillRegistryAbi` / `skillCollectionAbi`.
- `apps/web/` builds its wagmi config, public client, and env-overridable addresses on
  top of this package.

Neither app reads `contracts/` from the filesystem.
