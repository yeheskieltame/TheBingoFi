/** GET /referral/me (bearer token) - the account's invite code and how it's doing. */
export interface ReferralView {
  /** Share as `https://app.thebingofi.xyz/?ref=<code>`. */
  readonly code: string;
  /** New accounts that joined through the code. */
  readonly joined: number;
  /** Of those, the ones that finished a match once established (a day old, 3 qualifying matches). */
  readonly qualified: number;
  /** Whether this account itself joined through someone's code. */
  readonly referredBy: boolean;
}
