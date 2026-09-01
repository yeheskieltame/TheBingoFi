# Deployments

`<chainId>.json` is written automatically by `forge script script/Deploy.s.sol --broadcast` (four contract addresses plus the treasury).

- `91342.json` → GIWA Sepolia. Commit this file after every deploy, then run `./contracts/export-artifacts.sh` so `packages/chain` picks up the new addresses.
- `31337.json` → local anvil (test artefact, git-ignored, never committed or exported).

Apps never read these files directly — they import `@thebingofi/chain`.
