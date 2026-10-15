/**
 * The one display-name rule, for every place a player picks a name: rooms
 * (create/join/quick/bot), Plaza posts, club rosters and the Daily Challenge
 * (and, minus the reserved/word checks, the back office rename). A name is
 * shown to everyone - lobbies, the Room Browser, feed cards, leaderboards,
 * share images - and lands in Postgres text/jsonb columns, so it has to be
 * plain printable text: a NUL byte used to roll back a whole match record for
 * every player in it, and zero-width, bidi or filler characters let one name
 * pose as another or render blank.
 */
import { serverError } from "../errors.ts";
import { containsBlockedWord, foldForMatching } from "./moderation.ts";

export const MAX_NICKNAME_LENGTH = 24;

/**
 * Control and format characters (NUL, newlines, zero-width, bidi overrides,
 * soft hyphen, word joiner), other default-ignorables (Hangul fillers U+115F
 * U+1160 U+3164 U+FFA0, variation selectors), lone surrogates, private use,
 * line/paragraph separators and the blank Braille cell - except the glue emoji
 * sequences need (a ZWJ between pictographs, VS15/VS16 after an emoji, the
 * first group), so the technologist and red-heart emoji still work.
 */
const HIDDEN_RE =
  /((?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}])\u{200D}(?=\p{Extended_Pictographic})|(?<=\p{Emoji})[\u{FE0E}\u{FE0F}])|[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u{2800}]/gu;
/** No script stacks this many combining marks on one letter - that's "zalgo" text. */
const MARK_FLOOD_RE = /\p{M}{5,}/u;
const VISIBLE_RE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** Folded (moderation.ts) prefixes a player name may not start with: the bots' seat names and the game's own voice. */
const RESERVED_PREFIXES = ["Bot Lv", "Admin", "Moderator"].map(foldForMatching);
const BRAND = foldForMatching("TheBingoFi");

/** `text` without control or invisible characters (emoji glue stays, and so does any character in `keep`, e.g. "\n"). */
export function stripInvisible(text: string, keep = ""): string {
  return text.replace(HIDDEN_RE, (c: string, glue?: string) => (glue || keep.includes(c) ? c : ""));
}

/** Why `text` can't be shown as a name, or undefined. Shared with club names (clubStore.ts). */
export function unprintableReason(text: string, field: string): string | undefined {
  if (stripInvisible(text) !== text) return `${field} must not contain control or invisible characters`;
  if (MARK_FLOOD_RE.test(text)) return `${field} has too many combining marks`;
  if (!VISIBLE_RE.test(text)) return `${field} needs at least one visible letter, number or symbol`;
  // A Cyrillic "o" (U+043E) in an otherwise Latin name is a look-alike of someone else's.
  if (/\p{Script=Latin}/u.test(text) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(text)) {
    return `${field} must not mix Latin with Cyrillic or Greek letters`;
  }
  return undefined;
}

export type NicknameCheck = { readonly nickname: string } | { readonly error: string };

/**
 * Trims (inner space runs become one space, NFC), then checks the rule. A
 * `trusted` caller (the back office) may use reserved names and blocked words;
 * everything else still applies.
 */
export function checkNickname(value: unknown, trusted = false): NicknameCheck {
  if (typeof value !== "string") return { error: "nickname must be a string" };
  const nickname = value
    .trim()
    .replace(/\p{Zs}+/gu, " ")
    .normalize("NFC");
  if (nickname.length === 0) return { error: "nickname must not be empty" };
  if ([...nickname].length > MAX_NICKNAME_LENGTH) {
    return { error: `nickname must be at most ${MAX_NICKNAME_LENGTH} characters` };
  }
  const unprintable = unprintableReason(nickname, "nickname");
  if (unprintable) return { error: unprintable };
  if (trusted) return { nickname };
  const folded = foldForMatching(nickname);
  if (folded.includes(BRAND) || RESERVED_PREFIXES.some((prefix) => folded.startsWith(prefix))) {
    return { error: "That name is reserved" };
  }
  if (containsBlockedWord(nickname)) return { error: "nickname contains a blocked word" };
  return { nickname };
}

/** checkNickname for players: the cleaned name, or an INVALID_NICKNAME error. */
export function validateNickname(value: unknown): string {
  const result = checkNickname(value);
  if ("error" in result) throw serverError("INVALID_NICKNAME", result.error);
  return result.nickname;
}
