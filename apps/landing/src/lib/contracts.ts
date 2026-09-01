import { DEFAULT_CHAIN_ID, explorerAddressUrl, getDeployment, type ContractName } from "@thebingofi/chain";

/** Catalog order the on-chain section's table renders in (spec §6.1). */
const CONTRACT_ORDER: readonly ContractName[] = ["SkillRegistry", "SkillFactory", "SkillCollection", "Marketplace"];

export interface ContractRow {
  readonly name: ContractName;
  readonly address: `0x${string}`;
  readonly explorerUrl: string;
}

/** The four deployed contracts on the default chain, in catalog order, each with its explorer link. */
export function contractRows(): ReadonlyArray<ContractRow> {
  const deployment = getDeployment(DEFAULT_CHAIN_ID);
  return CONTRACT_ORDER.map((name) => {
    const address = deployment.contracts[name];
    return { name, address, explorerUrl: explorerAddressUrl(address) };
  });
}

/** How many characters of an address survive the truncation, either side of the ellipsis. */
const ADDRESS_HEAD = 6;
const ADDRESS_TAIL = 4;

/**
 * `0x453E…f308` - enough of an address to recognise at a glance, short enough
 * to sit in a phone-width column. The full value always travels with it (a
 * `title` and an `sr-only` span in OnChain.tsx), so nothing is actually lost.
 */
export function shortAddress(address: string): string {
  if (address.length <= ADDRESS_HEAD + ADDRESS_TAIL) return address;
  return `${address.slice(0, ADDRESS_HEAD)}\u2026${address.slice(-ADDRESS_TAIL)}`;
}

/** Platform treasury address — its public in-app profile is the showcase deep link (Social.tsx). */
export const TREASURY_ADDRESS: `0x${string}` = getDeployment(DEFAULT_CHAIN_ID).treasury;
