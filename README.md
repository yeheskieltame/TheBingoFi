<img src="assets/logo.png" alt="TheBingoFi" width="96" />

# TheBingoFi

Strategic multiplayer bingo, free-to-play, non-gambling. Gameplay is 100% web2; Skill NFTs live on GIWA
(OP Stack L2); skins are planned. Whitepaper: [docs/](docs/) · https://the-bingo-fi-a4951ed8.mintlify.site

| Surface | Where |
| --- | --- |
| Landing | https://thebingofi.xyz (Vercel, `apps/landing`) |
| Game | https://app.thebingofi.xyz (Vercel, `apps/web`) |
| Server | https://api.thebingofi.xyz (`apps/server`, Docker on the VPS — `deploy/`; not live yet) |

## Contracts — GIWA Sepolia (91342, verified)

| Contract | Address |
| --- | --- |
| SkillRegistry | [`0x81776A9D532B3e4Cc79f4A2D16f20285f0Ec3F54`](https://sepolia-explorer.giwa.io/address/0x81776A9D532B3e4Cc79f4A2D16f20285f0Ec3F54) |
| SkillFactory | [`0xE917b2aAE8Cc651CCCe507FC2D29492D8F263B1C`](https://sepolia-explorer.giwa.io/address/0xE917b2aAE8Cc651CCCe507FC2D29492D8F263B1C) |
| SkillCollection | [`0xA7D707b9434B59132f0c5fCeE23C489564dB4DAB`](https://sepolia-explorer.giwa.io/address/0xA7D707b9434B59132f0c5fCeE23C489564dB4DAB) |
| Marketplace | [`0x53926A22912Afa178b7D6BfC2181D9FE2616aC82`](https://sepolia-explorer.giwa.io/address/0x53926A22912Afa178b7D6BfC2181D9FE2616aC82) |

Prices are dynamic per unit: quote with `Marketplace.quote(skillId, amount)`; supply caps live on the collection. Detail: [contracts/README.md](contracts/README.md).

## Layout

```
apps/       landing · web · server
packages/   engine · protocol · chain · ui · i18n · config
contracts/  Foundry
docs/       Mintlify whitepaper
```

Server API contract: [apps/server/API.md](apps/server/API.md). Deploy: [DEPLOYMENT.md](DEPLOYMENT.md).

## Develop

```bash
pnpm install
pnpm dev                                   # web :3000 · server :3001 · landing :3002
pnpm turbo run lint typecheck test build   # what CI runs
pnpm format:check && pnpm lang:check
pnpm test:contracts                        # forge test
./contracts/export-artifacts.sh            # regenerate packages/chain after a contract change
```

The server runs in-memory without `DATABASE_URL`, so local dev and tests need no Postgres.
