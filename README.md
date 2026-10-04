<img src="assets/logo.png" alt="TheBingoFi" width="96" />

# TheBingoFi

Strategic multiplayer bingo, free-to-play, non-gambling. Gameplay is 100% web2; Skill & Skin NFTs live on GIWA
(OP Stack L2). Whitepaper: [docs/](docs/) · https://the-bingo-fi-a4951ed8.mintlify.site

| Surface | Where |
| --- | --- |
| Landing | https://thebingofi.xyz (Vercel, `apps/landing`) |
| Game | https://app.thebingofi.xyz (Vercel, `apps/web`) |
| Server | https://api.thebingofi.xyz (`apps/server`, Docker on the VPS — `deploy/`; not live yet) |

## Contracts — GIWA Sepolia (91342, verified)

| Contract | Address |
| --- | --- |
| SkillRegistry | [`0x453Ea80704A0d28c6a174c2eDACf49762813f308`](https://sepolia-explorer.giwa.io/address/0x453Ea80704A0d28c6a174c2eDACf49762813f308) |
| SkillFactory | [`0x1923eBbDd522c7FAd8BfCD8741372bff62109871`](https://sepolia-explorer.giwa.io/address/0x1923eBbDd522c7FAd8BfCD8741372bff62109871) |
| SkillCollection | [`0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077`](https://sepolia-explorer.giwa.io/address/0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077) |
| Marketplace | [`0xb3f468350c16906AA4E201CE4f7D464e0fb46D48`](https://sepolia-explorer.giwa.io/address/0xb3f468350c16906AA4E201CE4f7D464e0fb46D48) |

Prices are dynamic: always quote `Marketplace.priceOf(skillId)`. Detail: [contracts/README.md](contracts/README.md).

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
