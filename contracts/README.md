# contracts/ — TheBingoFi

The Solidity (Foundry) contracts for **ownership & catalog** of TheBingoFi's
Skill/Skin NFTs. In line with the architecture principle in the root
`CLAUDE.md`: **on-chain = ownership & catalog; off-chain = all gameplay**.
There is no betting/pot/stake mechanic of any kind here — only the primary NFT
sale.

## Architecture & Interaction Map

Who is allowed to call what, and where it flows:

```mermaid
flowchart TB
    Platform(["Platform admin<br/>(CREATOR_ROLE)"])
    Buyer(["Buyer<br/>(anyone, wallet)"])
    Treasury(["Treasury<br/>(revenue sink)"])

    subgraph OnChain["GIWA L2 (on-chain)"]
        Factory["SkillFactory<br/><i>skill release entry point</i>"]
        Registry["SkillRegistry<br/><i>SkillDef catalog</i>"]
        Market["Marketplace<br/><i>primary sale</i>"]
        Collection["SkillCollection<br/><i>ERC-1155 + 5% royalty</i>"]
    end

    subgraph OffChain["Off-chain (read-only against the chain)"]
        Server["Game Server"]
        FE["Web FE (wagmi/viem)"]
    end

    Platform -- "createSkill(def, maxSupply, basePrice)" --> Factory
    Factory -- "register(def)<br/>[REGISTRAR_ROLE]" --> Registry
    Factory -- "createSale(id, basePrice, supply)<br/>[LISTER_ROLE]" --> Market
    Buyer -- "priceOf(skillId) → quote<br/>buy(skillId, amount) + ETH ≥ quote×amount" --> Market
    Market -- "mint(buyer, id, amount)<br/>[MINTER_ROLE]" --> Collection
    Market -- "withdraw()" --> Treasury

    Server -. "getSkill / balanceOfBatch<br/>(loadout verification)" .-> Registry
    Server -.-> Collection
    FE -. "priceOf (quote) / sales (stock)" .-> Market
    FE -.-> Collection
```

Dashed lines = **read-only** (the server/FE never send a tx during gameplay).
Every solid arrow is role-guarded, and there is no other path: the only way a
token is minted is a purchase through the Marketplace, and the only way a skill
enters the catalog is `createSkill` on the Factory.

### Releasing a new skill (platform, 1 transaction)

```mermaid
sequenceDiagram
    actor P as Platform (CREATOR_ROLE)
    participant F as SkillFactory
    participant R as SkillRegistry
    participant M as Marketplace

    P->>F: createSkill(def, maxSupply, basePrice)
    F->>R: register(def) [REGISTRAR_ROLE]
    R->>R: skillId = nextSkillId++<br/>store SkillDef
    R-->>F: skillId
    R-->>R: emit SkillRegistered
    F->>M: createSale(skillId, basePrice, maxSupply) [LISTER_ROLE]
    M->>M: sales[skillId] = Sale(active, lastPurchaseAt=now)
    M-->>M: emit SaleCreated
    F-->>F: emit SkillCreated
    F-->>P: skillId
    Note over R,M: The skill is registered AND the sale is open<br/>in one tx — with no new contract deploy
```

### Purchase flow (user)

```mermaid
sequenceDiagram
    actor B as Buyer
    participant M as Marketplace
    participant C as SkillCollection
    participant I as Indexer / Game Server

    B->>M: priceOf(skillId) — quote the current price (call, free)
    B->>M: buy(skillId, amount) + msg.value ≥ quote × amount
    M->>M: check: sale exists? active? enough stock?<br/>unitPrice = priceOf() (once, from the current state)<br/>msg.value enough? (revert otherwise)
    M->>M: minted += amount, lastPurchaseAt = now<br/>(effects first — CEI)
    M->>C: mint(buyer, skillId, amount) [MINTER_ROLE]
    C-->>I: emit TransferSingle (mint)
    M-->>I: emit Purchased(skillId, buyer, amount, paid, unitPrice)
    M->>B: refund (msg.value − cost), if any<br/>(after the mint — a failed refund reverts)
    Note over I: the server refreshes the wallet's entitlement →<br/>the skill is immediately usable in a loadout
    Note over M: ETH stays in the contract until<br/>withdraw() → treasury (anyone may trigger it)
```

## The 4 Contracts at a Glance

| Contract | Role |
|---|---|
| **SkillRegistry** | The `SkillDef` catalog (skillId, effectType, charges, cooldown, maxPerLoadout, rarity, active, metadataURI). `effectType` (bytes32, e.g. `"WILD_DAUB"`) is only an identifier — **it is never executed on-chain**, it is mapped to logic in the game server. Only `REGISTRAR_ROLE` (held by SkillFactory) may `register()`. |
| **SkillFactory** | The platform's single entry point (`CREATOR_ROLE`) for releasing a new skill: one `createSkill(SkillDef, maxSupply, price)` call registers it in the Registry **and** opens the sale on the Marketplace right away. No new contract is deployed per skill. |
| **SkillCollection** | One ERC-1155 for all Skills & Skins. `tokenId == skillId` from SkillRegistry. Minting only through `MINTER_ROLE` (held by the Marketplace). Implements **EIP-2981** with a 5% default royalty (500 basis points). |
| **Marketplace** | The primary sale with **dynamic pricing** — `buy(skillId, amount)` is payable, mints straight to the buyer, follows checks-effects-interactions, and auto-refunds any overpayment. Revenue flows to the platform `treasury` via `withdraw()`. |

Role wiring (from `script/Deploy.s.sol`):
- `SkillFactory` → `REGISTRAR_ROLE` on SkillRegistry & `LISTER_ROLE` on Marketplace.
- `Marketplace` → `MINTER_ROLE` on SkillCollection.

## Dynamic Pricing (Marketplace v2)

The on-chain implementation of the economic model in `CONCEPT.md` §4: the
primary sale price is not a static number but a **scarcity ramp + demand
decay**, computed on the fly by `Marketplace.priceOf(skillId)`.

- **Scarcity ramp** — the closer to sold out, the more expensive (linear up to
  `scarcityBps` at `minted == maxSupply`, default `10000` = **+100%**):

  ```
  scarcityPremium = basePrice * scarcityBps * minted / maxSupply / 10000
  ```

- **Demand decay** — every full `decayInterval` (default `1 days`) without a
  purchase adds another `decayStepBps` of discount (default `500` = 5%), capped
  at `maxDiscountBps` (default `5000` = 50%). The discount **resets to 0** as
  soon as a new purchase happens (`lastPurchaseAt` is updated):

  ```
  discountBps = min(maxDiscountBps, (block.timestamp - lastPurchaseAt) / decayInterval * decayStepBps)
  ```

- **Final unit price**:

  ```
  priceOf(skillId) = (basePrice + scarcityPremium) * (10000 - discountBps) / 10000
  ```

- The parameters above (`scarcityBps`, `decayInterval`, `decayStepBps`,
  `maxDiscountBps`) are **one global set** shared by every sale, stored in
  `Marketplace.pricingParams()` and tunable at any time through
  `setPricingParams(...)` (`DEFAULT_ADMIN_ROLE`) — **without redeploying the
  contract**.
- `buy(skillId, amount)` computes `unitPrice` **once** from the state at the
  moment the tx executes (it does not climb midway through a multi-unit
  purchase), then `cost = unitPrice * amount`. `msg.value` must be `>= cost`
  (less → revert `InsufficientPayment(cost, msg.value)`); the excess is
  refunded to the buyer **after** the mint (CEI) — if the refund fails (e.g. a
  contract buyer with no `receive`), the whole tx reverts with `RefundFailed`
  (the buyer's funds are safe, no state is left half-applied).
- `priceOf(skillId)` can still be queried after a sale is sold out (useful for
  a "last price" / reference UI); only `buy()` reverts when sold out
  (`SoldOut`).

## Functions the Frontend Calls (wagmi/viem)

- **Price quote (REQUIRED before buying)**: `Marketplace.priceOf(skillId)` — a
  view returning the **current** unit price (scarcity premium + demand-decay
  discount already included, see the Dynamic Pricing section above). **The FE
  MUST quote through `priceOf` and never compute the price by hand from
  `basePrice`** — the price changes on every purchase (minted goes up) and
  continuously through decay (time passes), so the `basePrice` in
  `sales(skillId)` alone is not enough to display the correct purchase price.
- **Buying a skill/skin**: `Marketplace.buy(skillId, amount)` — `payable`,
  send `msg.value = priceOf(skillId) * amount` (quote through `priceOf` right
  before submitting the tx to minimize the gap caused by a moving price).
  `msg.value` may exceed the actual cost (the price is computed once from the
  state at execution time) — **the excess is refunded automatically** to the
  buyer in the same transaction, so the FE can send the quote + a small buffer
  as insurance without any risk of stuck funds. A `msg.value` below the cost
  reverts with `InsufficientPayment(expected, actual)`.
- **Stock & base price**: `Marketplace.sales(skillId)` → `(basePrice,
  maxSupply, minted, active, lastPurchaseAt)`. The FE uses it ONLY for stock
  ("X of Y left"), the rarity tier, and the discount badge (compared against
  `priceOf`) — **never** to compute the purchase price.
- **Ownership check**: `SkillCollection.balanceOfBatch(owners, skillIds)` —
  used by the server during matchmaking to verify a loadout, and by the FE for
  inventory/collection (one call for many ids; the single `balanceOf` is not
  used).
- **Skill catalog**: `SkillRegistry.nextSkillId()` then
  `SkillRegistry.getSkill(skillId)` for 1..n — fetches the full `SkillDef` for
  the game rules (`charges`/`cooldown`/`maxPerLoadout`) and `rarity`.

### What the app deliberately does NOT call

- **`SkillCollection.uri(skillId)` and the `SkillDef.metadataURI` field** — a
  skill's name, description, and assets are rendered from the game server
  endpoint (`GET /metadata/{id}.json`, see `apps/server/API.md`), which builds
  the JSON from the on-chain `effectType`/`rarity`. That means **the source of
  truth for UI metadata is the server, not the on-chain `uri()`** — changing
  the base URI or `metadataURI` on chain will NOT change what the app shows
  (it is still used by third-party wallets/marketplaces that read the ERC-1155
  standard).
- **`SkillCollection.royaltyInfo(tokenId, salePrice)`** (EIP-2981, 5%) — read
  independently by third-party secondary marketplaces on transfer; TheBingoFi's
  UI has no reason to call it itself.
- **`Marketplace.pricingParams()`** — the discount/hot badge can be derived
  from the gap between `priceOf` and `basePrice`, the raw parameters are not
  needed.
- **Every admin write function** (`createSkill`, `setActive`, `createSale`,
  `setPricingParams`, `setTreasury`, `setURI`, `setDefaultRoyalty`, `mint`,
  role management) — platform operations happen through `forge
  script`/explorer, not the UI. `mint` may only be called by the Marketplace
  (`MINTER_ROLE`).
- **`withdraw()`** — permissionless (funds can only flow to `treasury`),
  triggered by hand when sweeping revenue; there is no automated script/cron
  yet.
- **Secondary transfers** (`setApprovalForAll`/`safeTransferFrom`) — a P2P
  user-to-user marketplace is not in scope yet (see `CONCEPT.md`).

## Events for the Indexer / Server

> **Current status: there is no indexer/event listener yet.** The server uses a
> *live read per request* (a fresh `balanceOfBatch` on `loadout:set`) and the FE
> refreshes after a tx confirms — entitlements are always accurate with no risk
> of indexer lag. The table below is a reference for when history/analytics are
> needed (e.g. "best-selling skill", purchase notifications in the Plaza), not a
> description of something already running.

| Event | Contract | Purpose |
|---|---|---|
| `SkillCreated(skillId, effectType, maxSupply, price)` | SkillFactory | A new skill was released — the server syncs its catalog & the `effectType` → engine logic mapping. |
| `SkillRegistered(skillId, effectType)` | SkillRegistry | Redundant with `SkillCreated`, but useful should another registration path appear. |
| `SaleCreated(skillId, basePrice, maxSupply)` / `SaleActiveSet(skillId, active)` | Marketplace | Sale status for the FE store catalog. |
| `Purchased(skillId, buyer, amount, paid, unitPrice)` | Marketplace | The main indexer trigger — a user bought a skill, the server refreshes that wallet's entitlements. `unitPrice` = the per-unit price at tx time (for price history/analytics), `paid` = the actual total cost (net, refund excluded). |
| `PricingParamsUpdated(scarcityBps, decayInterval, decayStepBps, maxDiscountBps)` | Marketplace | Admin tuning of the global dynamic-pricing parameters — the FE can refresh the price calculation/curve it displays. |
| `TransferSingle(operator, from, to, id, value)` / `TransferBatch(...)` | SkillCollection (ERC-1155 standard) | Token transfer/mint/burn — the basis for a real-time inventory & ownership indexer (secondary-marketplace transfers included). |

## Live on GIWA Sepolia (chain 91342) — deployed & verified

| Contract | Address |
|---|---|
| SkillRegistry | [`0x453Ea80704A0d28c6a174c2eDACf49762813f308`](https://sepolia-explorer.giwa.io/address/0x453Ea80704A0d28c6a174c2eDACf49762813f308) |
| SkillFactory | [`0x1923eBbDd522c7FAd8BfCD8741372bff62109871`](https://sepolia-explorer.giwa.io/address/0x1923eBbDd522c7FAd8BfCD8741372bff62109871) |
| SkillCollection | [`0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077`](https://sepolia-explorer.giwa.io/address/0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077) |
| Marketplace | [`0xb3f468350c16906AA4E201CE4f7D464e0fb46D48`](https://sepolia-explorer.giwa.io/address/0xb3f468350c16906AA4E201CE4f7D464e0fb46D48) |

All verified on Blockscout (a redeploy — Marketplace v2 dynamic pricing,
2026-07-30). The catalog has been seeded with the 5 starter skills through
`script/SeedSkills.s.sol`, using **tiered supply & basePrice** to demonstrate
the scarcity tiers of dynamic pricing (see the Dynamic Pricing section above):

| id | Skill | maxSupply | basePrice |
|---|---|---|---|
| 1 | WILD_DAUB | 1000 | 0.0005 ETH |
| 2 | DOUBLE_CALL | 500 | 0.0008 ETH |
| 3 | GHOST_CALL | 250 | 0.001 ETH |
| 4 | CELL_SWAP | 100 | 0.002 ETH |
| 5 | NULLIFY | 10 | 0.01 ETH (super rare) |

The smaller the supply, the higher the basePrice from release, and the faster
it reaches the full scarcity premium (+100%) because `minted/maxSupply` climbs
faster per unit sold. The addresses are also available machine-readable in
`deployments/91342.json`.

## Deploying to GIWA Sepolia

1. Copy the env: from the repo root, fill in `.env` based on `.env.example`
   (`PRIVATE_KEY`, `TREASURY_ADDRESS` optional — defaults to the deployer
   address, `COLLECTION_URI` optional).
2. From the `contracts/` folder:

   ```bash
   forge script script/Deploy.s.sol --rpc-url giwa_sepolia --broadcast \
     --verify --verifier blockscout --verifier-url https://sepolia-explorer.giwa.io/api
   ```

   (`giwa_sepolia` is already defined in `foundry.toml` → `https://sepolia-rpc.giwa.io/`,
   rate-limited, do not use it for high production traffic.)

   **Verification**: GIWA Sepolia (chain 91342) is not registered with the
   Etherscan API v2 yet (check `https://api.etherscan.io/v2/chainlist`); its
   explorer is **Blockscout** — so verify through the Blockscout API as in the
   flags above, with no API key. If a deploy already went out without
   `--verify`, follow up per contract with
   `forge verify-contract <address> <Contract> --verifier blockscout --verifier-url
   https://sepolia-explorer.giwa.io/api --chain 91342`.

3. Once the broadcast succeeds, the script automatically writes
   `deployments/91342.json` (the GIWA Sepolia chain ID) holding all four
   contract addresses — see `deployments/README.md`.
4. Verify the contracts on the explorer (optional):
   `https://sepolia-explorer.giwa.io`.

Never commit a private key. `.env` is already in the root `.gitignore`.

### Exporting artifacts for the apps

```bash
./contracts/export-artifacts.sh
```

Runs `forge build`, then writes `packages/chain/abi/<Contract>.ts` (`export const <name>Abi = [...] as const`, full viem type inference) for the four contracts and `packages/chain/deployments/<chainId>.ts` for every committed `contracts/deployments/<chainId>.json` (anvil's 31337 is skipped). Server and web import these through `@thebingofi/chain`; never hand-edit them. CI re-runs the script and fails if the committed output differs.

## Where Deployed Addresses Live

`deployments/<chainId>.json` — written automatically by `script/Deploy.s.sol`
on every `--broadcast`. The FE and the server do NOT read this file directly:
run `./contracts/export-artifacts.sh` after a deploy, and both then import the
addresses (and ABIs) from `@thebingofi/chain`. Never hardcode an address in
application code. The format is documented in `deployments/README.md`.

## Development

```bash
forge build   # compile
forge test    # unit tests (52 tests, all must be green before touching src/)
forge coverage --no-match-coverage script   # coverage (100% in every column is required)
forge fmt     # format
```

The tests must cover: win-independent unit tests for each contract (Registry
role guards, Factory wiring, Collection mint/royalty, Marketplace buy/sale
lifecycle + dynamic pricing: scarcity ramp, demand decay, refund,
`setPricingParams` validation). Do not change logic in `src/` without making
sure `forge test` stays green and coverage stays at 100%.
