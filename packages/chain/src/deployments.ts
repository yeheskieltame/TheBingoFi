import { deployment91342 } from "../deployments/91342.ts";

export type ContractName = "SkillRegistry" | "SkillFactory" | "SkillCollection" | "Marketplace";

/** Shape of contracts/deployments/<chainId>.json as written by `forge script Deploy.s.sol --broadcast`. */
export interface Deployment {
  readonly chainId: number;
  readonly contracts: Readonly<Record<ContractName, `0x${string}`>>;
  readonly treasury: `0x${string}`;
  readonly timestamp: number;
}

const DEPLOYMENTS: Readonly<Record<number, Deployment>> = {
  [deployment91342.chainId]: deployment91342,
};

/** Live deployment for `chainId`. Throws for a chain with no committed deployment — callers that want "not configured" semantics should check `hasDeployment` first. */
export function getDeployment(chainId: number): Deployment {
  const deployment = DEPLOYMENTS[chainId];
  if (!deployment) {
    throw new Error(`No committed deployment for chain ${chainId}`);
  }
  return deployment;
}

export function hasDeployment(chainId: number): boolean {
  return chainId in DEPLOYMENTS;
}
