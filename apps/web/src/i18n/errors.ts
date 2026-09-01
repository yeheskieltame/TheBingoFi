import type { ErrorCode } from "@thebingofi/protocol";

import type { AppDictionary } from "./index.ts";

/**
 * A failure as the UI carries it around: the server's stable `code` (what we
 * localize from) plus its English diagnostic (what we show when there is no
 * code, or no translation for it yet). Both halves are kept because they
 * answer different questions - `code` is for the player, `message` is what a
 * developer needs in a bug report.
 *
 * Every reducer/hook that stores an error in this app stores THIS, not a bare
 * string: hooks/useRoom.ts, hooks/useDailyChallenge.ts, hooks/useQuests.ts.
 */
export interface UiError {
  readonly message: string;
  readonly code?: ErrorCode;
}

/**
 * Turns a wire failure into the sentence to render.
 *
 * The contract (see @thebingofi/protocol's errors.ts): `error` is an English
 * developer diagnostic whose wording is NOT stable, `code` is. So we look the
 * code up in the active dictionary and only fall back to the raw diagnostic
 * when there is nothing better - a failure with no code at all (a fetch that
 * never reached the server), or a code minted by a server newer than this
 * build. Falling back to the English text is deliberate: a wrong-language
 * sentence still tells the player something, an empty banner does not.
 */
export function errorMessage(dict: AppDictionary, code: ErrorCode | undefined, fallback: string): string {
  if (code === undefined) return fallback;
  // The index is total at compile time (en.ts's `errors` covers the whole
  // union, enforced by errors.test.ts), but not at runtime against a newer
  // server - hence the ?? rather than a bare lookup.
  return dict.errors[code] ?? fallback;
}
