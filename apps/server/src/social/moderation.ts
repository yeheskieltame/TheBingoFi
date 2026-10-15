/**
 * Clubhouse safety: a small slur/profanity filter for everything players type
 * into shared spaces. Plaza posts, replies and result-card opponents are
 * masked; nicknames and club names that contain a blocked word are refused
 * (social/nickname.ts, social/clubStore.ts). Deliberately a short list of
 * unambiguous words - anything subtler is what reports are for (three
 * distinct reporters hide a post, see plaza/plaza.ts).
 *
 * Matching runs on a folded copy of the text, so the usual dodges still hit:
 * case, full-width and accented letters, Cyrillic/Greek look-alikes, leetspeak
 * ("sh1t"), `_ - .` and zero-width characters inside a word ("Fuck_Club",
 * "fu\u{200B}ck"), spaced-out letters ("f u c k", "씨 발") and glued words
 * ("FuckClub"). Masking maps the hit back onto the original characters.
 * // ponytail: static lists; move them to the back office (live_ops) if moderators need to tune them.
 */

/**
 * How an English word may sit in the text: `any` matches inside other words
 * (slurs nobody spells innocently, so "FuckClub" hits), `start` only at the
 * start of a word (so "shitty" hits but "Yoshitaka" doesn't), `word` only as
 * a whole word.
 */
type Mode = "any" | "start" | "word";

const EN_WORDS: readonly (readonly [string, Mode])[] = [
  ["fuck", "any"],
  ["fck", "start"],
  ["fuk", "word"],
  ["shit", "start"],
  ["bullshit", "any"],
  ["bitch", "any"],
  ["cunt", "any"],
  ["asshole", "any"],
  ["dickhead", "any"],
  ["whore", "any"],
  ["slut", "any"],
  ["faggot", "any"],
  ["fag", "word"],
  ["fags", "word"],
  ["nigger", "any"],
  ["nigga", "any"],
  ["retard", "start"],
  ["kys", "word"],
];

/** Korean has no spaces inside compounds, so these match anywhere (minus KO_ALLOWED). */
const KO_WORDS = [
  "씨발",
  "시발",
  "씨빨",
  "씨팔",
  "씌발",
  "씨8",
  "ㅅㅂ",
  "ㅆㅂ",
  "병신",
  "븅신",
  "ㅂㅅ",
  "좆",
  "존나",
  "개새끼",
  "개새기",
  "개색기",
  "개색끼",
  "미친새끼",
  "지랄",
  "미친놈",
  "미친년",
  "니애미",
  "느금마",
];

/**
 * Innocent words that contain a blocked one: a hit fully inside one of these
 * is left alone. 출시발표/개시발표/도시발전 split as 출시+발표 etc., 시발점 is
 * "starting point", 씨발라 is "pick the seeds out".
 */
const EN_ALLOWED = ["scunthorpe", "snigger", "retardant", "shitake", "shiitake"];
const KO_ALLOWED = ["시발[점역]", "[가-힣]시발[표전매령견생행급송주효포족진사의]", "씨발라"];

/**
 * Leetspeak and look-alike letters, each folded to the Latin letter it poses
 * as ("<char><letter>" pairs): digits and symbols, Cyrillic, Greek, and a few
 * IPA/Latin extensions.
 */
const LOOKALIKES = new Map(
  [
    "0o 1i 3e 4a 5s 7t @a $s !i |i vu",
    "\u{430}a \u{435}e \u{451}e \u{456}i \u{457}i \u{458}j \u{43A}k \u{43C}m \u{43D}h \u{43E}o",
    "\u{440}p \u{441}c \u{442}t \u{443}y \u{445}x \u{455}s \u{501}d \u{446}u",
    "\u{3B1}a \u{3B5}e \u{3B9}i \u{3BA}k \u{3BD}u \u{3BF}o \u{3C1}p \u{3C4}t \u{3C5}u",
    "\u{131}i \u{142}l \u{283}s",
  ]
    .join(" ")
    .split(" ")
    .map((pair) => [pair.slice(0, -1), pair.slice(-1)] as const),
);

/** Punctuation people put inside a word to dodge a filter; dropped, but it still ends the word before it. */
const SEPARATOR_RE = /[_\-.\u{B7}\u{2022}~^+]/u;
/** Zero-width, format and other invisible characters (and combining marks left after NFKD); dropped without a trace. */
const IGNORED_RE = /[\p{Cc}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}]/u;
const SPACE_RE = /[\s\u{2800}]/u;
const HANGUL_RE = /\p{Script=Hangul}/u;
const WORD_CHAR_RE = /[\p{L}\p{N}*]/u;

interface Unit {
  /** One folded character (astral characters become "#", so string index = unit index). */
  readonly ch: string;
  /** The original UTF-16 range this character came from. */
  readonly from: number;
  readonly to: number;
  /** A separator was dropped right before it. */
  readonly afterSeparator: boolean;
}

/** Folds one original character: NFKC for Hangul (so ㅅ matches whatever jamo form), NFKD minus accents elsewhere, lower case, look-alikes. */
function foldChar(char: string): string {
  if (HANGUL_RE.test(char)) return char.normalize("NFKC");
  return [...char.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")]
    .map((c) => LOOKALIKES.get(c) ?? (c.length > 1 ? "#" : c))
    .join("");
}

function fold(text: string): Unit[] {
  const units: Unit[] = [];
  let separated = false;
  let i = 0;
  for (const char of text) {
    const from = i;
    i += char.length;
    if (SPACE_RE.test(char)) {
      if (units.at(-1)?.ch !== " ") units.push({ ch: " ", from, to: i, afterSeparator: false });
      separated = false;
    } else if (SEPARATOR_RE.test(char)) {
      separated = true;
    } else if (!IGNORED_RE.test(char)) {
      for (const ch of foldChar(char)) units.push({ ch, from, to: i, afterSeparator: separated });
      separated = false;
    }
  }
  // Spaced-out letters ("f u c k", "씨 발") read as one word: drop a space between two one-letter tokens.
  const tokenLength = (at: number, step: 1 | -1) => {
    let n = 0;
    for (let k = at; units[k] && units[k]!.ch !== " "; k += step) n++;
    return n;
  };
  return units.filter((u, k) => u.ch !== " " || tokenLength(k - 1, -1) !== 1 || tokenLength(k + 1, 1) !== 1);
}

/** A regex source for a word: a vowel may be starred out ("f*ck") and, unless it must be a whole word, each letter may repeat ("fuuuck"). */
function wordSource(word: string, mode: Mode): string {
  const repeat = mode === "word" ? "" : "+";
  return [...word].map((c) => ("aeiou".includes(c) ? `[${c}*]` : c) + repeat).join("");
}

/** Korean syllables may have junk (digits, Latin, symbols) between them: "병1신". */
function koSource(word: string): string {
  return [...word.normalize("NFKC")].join("[^\\s\\p{Script=Hangul}]{0,2}");
}

const EN_PATTERNS = EN_WORDS.map(([word, mode]) => ({ re: new RegExp(wordSource(word, mode), "gu"), mode }));
const KO_PATTERN = { re: new RegExp(KO_WORDS.map(koSource).join("|"), "gu"), mode: "any" as Mode };
const ALLOWED_PATTERN = new RegExp([...EN_ALLOWED, ...KO_ALLOWED].join("|"), "gu");

/** Original UTF-16 ranges [from, to) of every blocked word in `text`. */
function blockedRanges(text: string): [number, number][] {
  const units = fold(text);
  const folded = units.map((u) => u.ch).join("");
  const allowed = [...folded.matchAll(ALLOWED_PATTERN)].map((m) => [m.index, m.index + m[0].length] as const);
  const startsWord = (k: number) =>
    k === 0 || units[k]!.afterSeparator || units[k - 1]!.ch === " " || !WORD_CHAR_RE.test(units[k - 1]!.ch);
  const endsWord = (k: number) => k === units.length || units[k]!.afterSeparator || !WORD_CHAR_RE.test(units[k]!.ch);

  const ranges: [number, number][] = [];
  for (const { re, mode } of [...EN_PATTERNS, KO_PATTERN]) {
    for (const m of folded.matchAll(re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (mode !== "any" && !startsWord(start)) continue;
      if (mode === "word" && !endsWord(end)) continue;
      if (allowed.some(([a, b]) => a <= start && end <= b)) continue;
      ranges.push([units[start]!.from, units[end - 1]!.to]);
    }
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** `text` with every blocked word (and anything hidden inside it) replaced by one asterisk per character. */
export function cleanText(text: string): string {
  let out = "";
  let at = 0;
  for (const [from, to] of blockedRanges(text)) {
    if (to <= at) continue;
    const start = Math.max(from, at);
    out += text.slice(at, start) + "*".repeat([...text.slice(start, to)].length);
    at = to;
  }
  return out + text.slice(at);
}

export function containsBlockedWord(text: string): boolean {
  return blockedRanges(text).length > 0;
}

/** Letters and digits only, folded like the filter does - "B0t Lv10" -> "botlvio". For "is this name reserved" checks. */
export function foldForMatching(text: string): string {
  return fold(text)
    .map((u) => u.ch)
    .join("")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** How many distinct players must report a Plaza message before it is hidden for everyone. */
export const REPORTS_TO_HIDE = 3;
