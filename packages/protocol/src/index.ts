// Named explicitly rather than `export type *`: errors.ts is the one module
// here with a runtime export (ALL_ERROR_CODES - see its doc), and a `type *`
// re-export alongside a value re-export of the same module double-exports the
// name (import-x/export).
export type { ErrorCode, LoadoutFailureCode } from "./errors.ts";
export { ALL_ERROR_CODES } from "./errors.ts";
export { STAMPS } from "./social.ts";
export type {
  ActivityData,
  ActivityEvent,
  ActivityKind,
  ClubCreatePayload,
  ClubDetail,
  ClubGetAckData,
  ClubGetPayload,
  ClubJoinPayload,
  ClubListAckData,
  ClubMemberView,
  ClubSummary,
  FeedHistoryAckData,
  FeedHistoryPayload,
  FeedReactAckData,
  FeedReactPayload,
  FeedReactionPayload,
  PlazaReportAckData,
  PlazaReportPayload,
  Stamp,
} from "./social.ts";
// The back office quest editor's choices (runtime values, so not under `export type *`).
export { GAME_EVENT_TYPES, QUEST_WINDOWS } from "@thebingofi/engine/quest";
// Re-exported for client convenience: QuestCompletedPayload.title and
// QuestDef.title (re-exported from ./protocol.ts below) are both
// LocalizedText, so consumers (apps/web) can import the type straight from
// @thebingofi/protocol without also depending on @thebingofi/i18n directly.
export type { LocalizedText } from "@thebingofi/i18n/text";
export type * from "./protocol.ts";
export type * from "./views.ts";
export type * from "./plaza.ts";
export type * from "./leaderboard.ts";
export type * from "./room.ts";
export type * from "./progression.ts";
export type * from "./points.ts";
export type * from "./admin.ts";
export type * from "./referral.ts";
export type * from "./faucet.ts";
