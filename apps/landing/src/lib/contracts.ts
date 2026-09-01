import { DEFAULT_CHAIN_ID, getDeployment, type ContractName } from "@thebingofi/chain";

import { explorerAddressUrl } from "./links.ts";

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

/** Platform treasury address — its public in-app profile is the showcase deep link (Social.tsx). */
export const TREASURY_ADDRESS: `0x${string}` = getDeployment(DEFAULT_CHAIN_ID).treasury;
