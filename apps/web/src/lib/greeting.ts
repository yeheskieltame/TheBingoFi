/**
 * Time-of-day bucket for the Home greeting row ("Good evening, NAME" - the
 * launcher reference's opening line). Pure so it is testable without a DOM
 * or a fake clock: the caller passes the LOCAL hour it read
 * (`new Date().getHours()`), which also keeps the greeting honest for a
 * player whose timezone is nothing like the server's.

 */
export function greetingKeyFor(hour: number): "morning" | "afternoon" | "evening" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

/**
 * The Home greeting, arranged as TWO STACKED LINES (LUMEN, spec 2026-09-04
 * §5): a small tracked-caps line in cream-muted, and the player's NAME as a
 * huge gilt display line. It is the launcher's opening display moment, and
 * the only rendering restructure the light layer makes.
 *
 * The split is driven by the TEMPLATE ITSELF, so no dictionary entry changes
 * and no locale is special-cased in the component:
 *
 * - `en` ("Good afternoon, {name}") puts the sentence BEFORE the name, so the
 *   sentence is the small line and it sits ABOVE the name.
 * - `ko` ("{name}님, 좋은 오후예요") puts the name FIRST and glues an honorific
 *   to it. `님,` therefore has to stay welded to the name on the display line
 *   - breaking it would leave a bare name and an orphaned particle, which is
 *   not Korean - and the remaining fragment becomes the small line BELOW.
 *
 * That is what `glue` and `leadBelow` are for. The rule that produces them:
 * whatever sits between the name and the first comma is glue; the rest of the
 * sentence is the lead. Reading order is preserved in both arrangements, so
 * the heading still announces "Good afternoon, KIEL" / "김바둑님, 좋은 오후예요"
 * to a screen reader exactly as the one-line version did.
 */
export interface StackedGreeting {
  /** The small tracked-caps line - the sentence without the name. Empty before mount, when the template is a bare "{name}". */
  readonly lead: string;
  /** What must stay welded to the name on the display line (ko's "님,"); empty for a name-last locale. */
  readonly glue: string;
  /** True when `lead` reads AFTER the name line, i.e. the template put the name first. */
  readonly leadBelow: boolean;
}

export function stackedGreeting(template: string): StackedGreeting {
  const [before = "", after = ""] = template.split("{name}");

  // Name-last (en): everything before the placeholder is the lead, and there
  // is nothing left to glue.
  if (before.trim().length > 0) return { lead: before.trim(), glue: after.trim(), leadBelow: false };

  // Name-first (ko): the honorific and its comma ride with the name.
  // A comma is the boundary wherever there is one; a space is the fallback,
  // so a template with neither keeps the whole fragment glued rather than
  // silently tearing a word in half.
  const comma = after.indexOf(",");
  const boundary = comma >= 0 ? comma + 1 : after.indexOf(" ");
  if (boundary < 0) return { lead: "", glue: after.trim(), leadBelow: true };

  return { lead: after.slice(boundary).trim(), glue: after.slice(0, boundary).trim(), leadBelow: true };
}

/** Hangul, kana and CJK ideographs: about a full em wide, where a Latin capital is about 0.6. */
const WIDE_GLYPH_RE = /[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-鿿가-힯＀-￯]/u;

/**
 * How wide the greeting's name line is, in average Latin capitals - what
 * globals.css's `.greeting-name` divides its room by, so a long name (or ko's
 * "님,") shrinks to fit beside the mascot instead of running under it. Never
 * below 4: a short name stops growing at the line's display size anyway.
 */
export function nameWidthUnits(text: string): number {
  let units = 0;
  for (const glyph of text) units += WIDE_GLYPH_RE.test(glyph) ? 1.6 : 1;
  return Math.max(4, units);
}
