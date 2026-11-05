/**
 * The in-app test-ETH faucet (apps/server faucet/faucet.ts): the server's own
 * funded wallet sends a small drip of GIWA Sepolia ETH to the account's linked
 * wallet, so a new player can pay gas and buy a first skill without leaving
 * the game. Testnet ETH has no money value.
 *
 * What a claim needs, checked in this order (the first one that fails is the status):
 * - "disabled": the server has no faucet wallet configured.
 * - "linkWallet": the account has no linked wallet.
 * - "playFirst": the account hasn't finished a match yet.
 * - "cooldown": the account or its wallet claimed within the cooldown (see nextClaimAt).
 * - "empty": the faucet wallet is low or today's claim budget is spent.
 * - "funded": the wallet already holds enough test ETH.
 * - "ready": a claim would go through.
 */
export type FaucetStatus = "ready" | "disabled" | "linkWallet" | "playFirst" | "cooldown" | "empty" | "funded";

/** GET /faucet/me (bearer token). */
export interface FaucetView {
  readonly status: FaucetStatus;
  /** Wei per claim, as a decimal string ("0" when disabled). */
  readonly amountWei: string;
  /** ISO time the cooldown ends; null unless status is "cooldown". */
  readonly nextClaimAt: string | null;
}

/** POST /faucet/claim (bearer token). Not-ready claims fail with FAUCET_NOT_READY; re-read GET /faucet/me for why. */
export interface FaucetClaimResponse {
  readonly txHash: string;
  readonly amountWei: string;
  readonly nextClaimAt: string;
}
