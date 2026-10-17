/**
 * Plaza wire types: the global social feed's message shape and the structured
 * attachment a message can carry. Transport shapes only - validation, rate
 * limiting, and `skillId` -> `attachment` normalization all live server-side
 * in apps/server/src/plaza/plaza.ts.
 */

/**
 * Structured attachment a Plaza message can carry, in place of (or alongside)
 * the legacy `skillId` field - docs/social-growth.mdx's "showcase" use case, now
 * covering three shapes: a skill card, a match result card, and a board
 * snapshot. Exact shape mandated by the FE contract (apps/server/API.md's
 * "Plaza chat" section) - do not rename/reshape fields here without also
 * updating the web client. Every kind is validated strictly by the server
 * (apps/server/src/plaza/plaza.ts, validateAttachment) - this is user input,
 * never trusted as-is.
 */
export type PlazaAttachment =
  | { kind: "skill"; skillId: number }
  | { kind: "result"; won: boolean; lines: number; calls: number; opponent?: string }
  | { kind: "board"; numbers: number[]; marked?: number[] };

export interface PlazaMessage {
  readonly id: string;
  readonly nickname: string;
  readonly text: string;
  /** Skill token id the sender is showing off, if any - see docs/social-growth.mdx. Legacy field, superseded by `attachment` - see apps/server/src/plaza/plaza.ts's module doc. */
  readonly skillId?: number;
  /** Id of the parent message this replies to, absent for a top-level post - see apps/server/src/plaza/plaza.ts's module doc. */
  readonly replyTo?: string;
  readonly at: number;
  /** Structured showcase attachment (skill card / result card / board snapshot) - see PlazaAttachment and apps/server/src/plaza/plaza.ts's module doc on `skillId` normalization. */
  readonly attachment?: PlazaAttachment;
  /** The author's linked wallet (lowercase), if any - their public profile lives at /profile/<wallet>. */
  readonly wallet?: string;
  readonly author?: string;
}

/**
 * One item of GET /plaza/recent (apps/server/src/api/http.ts): a read-only
 * projection of the newest top-level plaza posts for summary surfaces (the
 * web app's right rail). Attachments are summarized as a boolean - summary
 * surfaces render text snippets only.
 */
export interface PlazaRecentItem {
  readonly id: string;
  readonly nickname: string;
  readonly text: string;
  readonly at: number;
  readonly hasAttachment: boolean;
}
