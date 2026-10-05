# contracts/ — TheBingoFi

Foundry project for the Skill & Skin NFTs on GIWA Sepolia (chain 91342). On-chain holds ownership and the catalog
only; every skill effect runs on the game server. Free-to-play, non-gambling: nothing here pools, stakes, or pays out.

## Contracts

| Contract | Upgradeable | Role in the system |
| --- | --- | --- |
| `SkillRegistry` | UUPS proxy | Catalog: `SkillDef { effectType, kind, charges, maxPerLoadout, rarity, active }`. `kind` 0 = skill, 1 = skin. Skills need an allowlisted `effectType`; skins carry none. |
| `SkillCollection` | no | One ERC-1155 for every skill and skin (`tokenId == skillId`). Per-id cap, soulbound flag and kind, set once. Burnable, pausable, EIP-2981 royalty (default 5%, max 10%). |
| `Marketplace` | UUPS proxy | Primary sale (mint on purchase) with per-unit dynamic pricing, plus EIP-712 vouchers that mint items for off-chain credits. Proceeds go to the treasury. |
| `SkillFactory` | no | `createSkill(def, maxSupply, soulbound, basePrice, maxPerTx, maxPerWallet)`: register + configure + open the sale in one transaction. `basePrice` 0 = voucher-only. |

Admin on every contract is `AccessControlDefaultAdminRules`: handing admin over takes two steps and a delay (3 days by
default). Upgrades (`_authorizeUpgrade`) need the admin role. Treasury and royalty receiver are a separate address from
the deployer.

### Roles after `Deploy.s.sol`

| Contract | Role | Holder |
| --- | --- | --- |
| `SkillCollection` | `MINTER_ROLE` | Marketplace proxy |
| `SkillCollection` | `CONFIGURATOR_ROLE` | SkillFactory |
| `SkillRegistry` | `REGISTRAR_ROLE` | SkillFactory |
| `Marketplace` | `SALES_ROLE` | SkillFactory |
| `Marketplace` | `VOUCHER_SIGNER_ROLE` | `VOUCHER_SIGNER` (the game server's key), if set |
| `SkillFactory` | `CREATOR_ROLE` | deployer (the platform) |
| all four | `DEFAULT_ADMIN_ROLE` | deployer, behind the admin delay |

The deployer holds no minter or configurator role.

## Pricing

Unit `i` (0-based) of a purchase costs `basePrice + basePrice * scarcityBps * (minted + i) / (maxSupply * 10000)`,
summed in closed form. A drought discount (`decayStepBps` per idle `decayInterval`, capped at `maxDiscountBps`) applies
to the first unit only, and any purchase resets it. `minted` is the collection's circulating supply. Defaults: +100% at
sold-out, 5% per idle day, capped at 50%. Bounds: `scarcityBps <= 20000`, `maxDiscountBps <= 5000`,
`decayInterval >= 1 hour`, `decayStepBps <= maxDiscountBps`.

`buy(id, amount, maxTotal, deadline)` charges the live `quote(id, amount)`, reverts above `maxTotal` or after
`deadline`, and refunds any excess `msg.value` in the same transaction. Each sale has `maxPerTx` and `maxPerWallet`
(0 = unlimited). Inactive skills and closed sales can't be bought.

## Vouchers

`redeem(Voucher{to, id, amount, nonce, deadline}, signature)`: an EIP-712 voucher signed by a `VOUCHER_SIGNER_ROLE` key
mints `amount` of `id` to `to`. Anyone may submit it (gasless for the player); each nonce works once. The collection
cap and the registry's `active` flag still apply. `voucherDigest(voucher)` returns the digest to sign.

## Deploy

```bash
cd contracts
# .env: PRIVATE_KEY, TREASURY_ADDRESS (must differ from the deployer); optional VOUCHER_SIGNER, COLLECTION_URI, ADMIN_DELAY
forge script script/Deploy.s.sol --rpc-url giwa_sepolia --broadcast \
  --verify --verifier blockscout --verifier-url https://sepolia-explorer.giwa.io/api
forge script script/SeedSkills.s.sol --rpc-url giwa_sepolia --broadcast   # the five starter skills
./export-artifacts.sh                                                     # ABIs + addresses -> packages/chain
```

`Deploy.s.sol` writes `deployments/<chainId>.json` (proxies under their contract names, plus `implementations` and
`treasury`). `COLLECTION_URI` defaults to `https://api.thebingofi.xyz/metadata/{id}.json`.

## Develop

```bash
forge build
forge test                                         # unit, fuzz, invariant, upgrade and deploy-script tests
forge coverage --no-match-coverage "(script|test)/" # 100% lines and branches on src/
```

Libraries are git submodules pinned to tagged releases: `openzeppelin-contracts` and `openzeppelin-contracts-upgradeable`
at v5.7.0, plus `forge-std`.
