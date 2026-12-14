/**
 * Clubhouse safety: a small slur/profanity filter for everything players type
 * into shared spaces. Plaza posts, replies and result-card opponents are
 * masked; nicknames and club names that contain a blocked word are refused
 * (nickname.ts, the server's social/clubStore.ts), and so are names in a
 * "beat my Daily" link (the web app's lib/dailyChallenge.ts). Deliberately a
 * short list of unambiguous words - anything subtler is what reports are for
 * (the server's plaza/plaza.ts hides a post enough players report). The same matcher
 * finds names that pose as staff, the game or its bots (containsReservedName).
 *
 * Matching runs on a folded copy of the text, so the usual dodges still hit:
 * case, full-width and accented letters, Cyrillic/Greek look-alikes, leetspeak
 * ("sh1t", "ni99er", "bu11shit"), `_ - .` and zero-width characters inside a
 * word ("Fuck_Club", "fu\u{200B}ck"), spaced-out letters ("f u c k", "씨 발")
 * and glued words ("FuckClub"). Masking maps the hit back onto the original
 * characters.
 * // ponytail: static lists; move them to the back office (live_ops) if moderators need to tune them.
 */

/**
 * How an English word may sit in the text: `any` matches inside other words
 * (slurs nobody spells innocently, so "FuckClub" hits), `start` only at the
 * start of a word (so "shitty" hits but "Yoshitaka" doesn't), `word` only as
 * a whole word. A digit next to letters also ends a word ("GM2", "Admin1").
 * A space in an entry may be left out ("killyourself").
 */
type Mode = "any" | "start" | "word";

const EN_WORDS: readonly (readonly [string, Mode])[] = [
  ["fuck", "any"],
  ["fck", "start"],
  ["fuk", "word"],
  ["fuq", "word"],
  ["phuck", "any"],
  ["phuk", "word"],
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
  ["kike", "word"],
  ["kikes", "word"],
  ["rape", "word"],
  ["rapes", "word"],
  ["raped", "word"],
  ["rapist", "start"],
  ["nazi", "word"],
  ["nazis", "word"],
  ["hitler", "start"],
  ["retard", "start"],
  ["kys", "word"],
  ["kill yourself", "start"],
  ["kill urself", "start"],
];

/** Korean has no spaces inside compounds, so these match anywhere (minus KO_ALLOWED). Jamo abbreviations included. */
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
  "ㅈ같",
  "존나",
  "ㅈㄴ",
  "개새끼",
  "개새기",
  "개색기",
  "개색끼",
  "ㄱㅅㄲ",
  "미친새끼",
  "지랄",
  "미친놈",
  "미친년",
  "니애미",
  "느금마",
];

/**
 * Names that pose as the people running the game, the game itself or its bots
 * (the bot seat reads "Bot Lv5" / "봇 Lv5"). Whole words, so "Admiral",
 * "Gmail" and "Staffordshire" are fine; "admin" and "moderator" also hit
 * inside a word ("KimAdmin", "administrator") except in "badminton".
 */
const RESERVED_EN: readonly (readonly [string, Mode])[] = [
  ["admin", "any"],
  ["moderator", "any"],
  ["mod team", "word"],
  ["support team", "word"],
  ["official", "word"],
  ["staff", "word"],
  ["gm", "word"],
  ["bot lv", "start"],
  ["bot level", "start"],
  ["bingofi", "any"],
  ["bingo fi", "word"],
];
const RESERVED_KO = ["관리자", "운영자", "운영팀", "운영진"];

/**
 * Innocent words that contain a blocked or reserved one: a hit fully inside
 * one of these is left alone. 출시발표/개시발표/도시발전 split as 출시+발표 etc.,
 * 시발점 is "starting point", 씨발라 is "pick the seeds out".
 */
const EN_ALLOWED = ["scunthorpe", "snigger", "retardant", "shitake", "shiitake", "badminton"];
const KO_ALLOWED = ["시발[점역]", "[가-힣]시발[표전매령견생행급송주효포족진사의]", "씨발라"];

/** What `1` and `|` fold to: a letter that reads as either i or l ("sh1t", "bu11shit"). */
const I_OR_L = "\u{1C0}";

/**
 * Leetspeak and look-alike letters, each folded to the Latin letter it poses
 * as ("<char><letter>" pairs): digits and symbols, Cyrillic, Greek, and a few
 * IPA/Latin extensions.
 */
const LOOKALIKES = new Map(
  [
    `0o 1${I_OR_L} 3e 4a 5s 6g 7t 9g @a $s !i |${I_OR_L} vu`,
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
const DIGIT_RE = /\p{N}/u;
const WORD_CHAR_RE = /[\p{L}\p{N}*]/u;
/** Longest run of one folded letter that fold keeps (and the most repeats a pattern letter takes). */
const MAX_RUN = 3;

interface Unit {
  /** One folded character (astral characters become "#", so string index = unit index). */
  readonly ch: string;
  /** The original UTF-16 range this character came from. */
  readonly from: number;
  readonly to: number;
  /** A separator was dropped right before it. */
  readonly afterSeparator: boolean;
  /** It was a digit, even if it folded to a letter. */
  readonly digit: boolean;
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
      if (units.at(-1)?.ch !== " ") units.push({ ch: " ", from, to: i, afterSeparator: false, digit: false });
      separated = false;
    } else if (SEPARATOR_RE.test(char)) {
      separated = true;
    } else if (!IGNORED_RE.test(char)) {
      const digit = DIGIT_RE.test(char);
      for (const ch of foldChar(char)) units.push({ ch, from, to: i, afterSeparator: separated, digit });
      separated = false;
    }
  }
  // Spaced-out letters ("f u c k", "씨 발") read as one word: drop a space between two one-letter tokens.
  const tokenLength = (at: number, step: 1 | -1) => {
    let n = 0;
    for (let k = at; units[k] && units[k]!.ch !== " "; k += step) n++;
    return n;
  };
  const spaced = units.filter((u, k) => u.ch !== " " || tokenLength(k - 1, -1) !== 1 || tokenLength(k + 1, 1) !== 1);
  // A run of one letter ("fuuuuuck") keeps MAX_RUN units; the rest merge into the last one (see wordSource).
  const capped: Unit[] = [];
  for (const u of spaced) {
    const run = capped.slice(-MAX_RUN);
    if (run.length === MAX_RUN && !u.afterSeparator && run.every((r) => r.ch === u.ch && r.digit === u.digit)) {
      capped[capped.length - 1] = { ...capped.at(-1)!, to: u.to };
    } else {
      capped.push(u);
    }
  }
  return capped;
}

/** One letter of an entry as a regex: a vowel may be starred out ("f*ck"), and i and l also match a folded 1 or |. */
function letterSource(c: string): string {
  if (c === "i") return `[i*${I_OR_L}]`;
  if (c === "l") return `[li${I_OR_L}]`;
  return "aeou".includes(c) ? `[${c}*]` : c;
}

/**
 * A regex source for an entry, folded like the text ("lv" looks for "lu"):
 * unless it must be a whole word, each letter may repeat ("fuuuck"); a space
 * is optional. Repeats are bounded by MAX_RUN (fold caps a run of one letter
 * at MAX_RUN), never `+`: neighbouring letters can overlap ("ll" in "kill"
 * both take a folded 1), and unbounded ones made matching polynomial in the
 * text length. Bounded, every match attempt is constant work, so a scan is linear.
 */
function wordSource(word: string, mode: Mode): string {
  const folded = [...word].map((c) => LOOKALIKES.get(c) ?? c).join("");
  if (mode === "word") return [...folded].map((c) => (c === " " ? " ?" : letterSource(c))).join("");
  return folded.replace(/(.)\1*/gu, (run, c: string) =>
    c === " " ? " ?" : `${letterSource(c)}{${run.length},${MAX_RUN}}`,
  );
}

/** Korean syllables may have junk (digits, Latin, symbols) between them: "병1신". */
function koSource(word: string): string {
  return [...word.normalize("NFKC")].join("[^\\s\\p{Script=Hangul}]{0,2}");
}

interface Pattern {
  readonly re: RegExp;
  readonly mode: Mode;
}

function patternsOf(en: readonly (readonly [string, Mode])[], ko: readonly string[]): Pattern[] {
  const patterns = en.map(([word, mode]) => ({ re: new RegExp(wordSource(word, mode), "gu"), mode }));
  return [...patterns, { re: new RegExp(ko.map(koSource).join("|"), "gu"), mode: "any" }];
}

const BLOCKED_PATTERNS = patternsOf(EN_WORDS, KO_WORDS);
const RESERVED_PATTERNS = [
  ...patternsOf(RESERVED_EN, RESERVED_KO),
  // The Korean bot seat label: "봇 Lv5", "봇Lv5", "봇 레벨5".
  { re: new RegExp(`봇 ?(${wordSource("lv", "word")}|레벨)`, "gu"), mode: "any" as Mode },
];
const ALLOWED_PATTERN = new RegExp([...EN_ALLOWED.map((w) => wordSource(w, "word")), ...KO_ALLOWED].join("|"), "gu");

/** Original UTF-16 ranges [from, to) of every hit of `patterns` in `text`. */
function rangesOf(text: string, patterns: readonly Pattern[]): [number, number][] {
  const units = fold(text);
  const folded = units.map((u) => u.ch).join("");
  const allowed = [...folded.matchAll(ALLOWED_PATTERN)].map((m) => [m.index, m.index + m[0].length] as const);
  /** Between k-1 and k: a space, a separator, a non-word character, or where digits meet letters. */
  const boundary = (k: number) =>
    units[k]!.afterSeparator ||
    !WORD_CHAR_RE.test(units[k - 1]!.ch) ||
    !WORD_CHAR_RE.test(units[k]!.ch) ||
    units[k - 1]!.digit !== units[k]!.digit;
  const startsWord = (k: number) => k === 0 || boundary(k);
  const endsWord = (k: number) => k === units.length || boundary(k);

  const ranges: [number, number][] = [];
  for (const { re, mode } of patterns) {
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
  for (const [from, to] of rangesOf(text, BLOCKED_PATTERNS)) {
    if (to <= at) continue;
    const start = Math.max(from, at);
    out += text.slice(at, start) + "*".repeat([...text.slice(start, to)].length);
    at = to;
  }
  return out + text.slice(at);
}

export function containsBlockedWord(text: string): boolean {
  return rangesOf(text, BLOCKED_PATTERNS).length > 0;
}

/** Whether `text` poses as staff, the game or one of its bots (RESERVED_EN/RESERVED_KO). For names, not chat. */
export function containsReservedName(text: string): boolean {
  return rangesOf(text, RESERVED_PATTERNS).length > 0;
}

/**
 * Whether `text` is written in Cyrillic or Greek letters that all have a Latin
 * twin (Cyrillic "Сосо" reads as "Coco"), so it can pose as another club's Latin name.
 * A real Russian or Greek word almost always has a letter without one (б, д, λ).
 */
export function posesAsLatin(text: string): boolean {
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  return (
    letters.some((c) => /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(c)) &&
    letters.every((c) => /^[a-z]$/.test(foldChar(c)))
  );
}
