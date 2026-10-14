/**
 * Clubhouse safety: a small slur/profanity mask applied to everything players
 * type into shared spaces (Plaza posts and replies). Deliberately a short
 * list of unambiguous words - anything subtler is what reports are for (three
 * distinct reporters hide a post, see plaza/plaza.ts).
 * // ponytail: static list; move it to the back office (live_ops) if moderators need to tune it.
 */

/** English words match whole words only, so "class" or "scrap" stay intact. */
const EN_WORDS = [
  "fuck",
  "fucking",
  "fucker",
  "motherfucker",
  "shit",
  "bullshit",
  "bitch",
  "cunt",
  "asshole",
  "dick",
  "pussy",
  "whore",
  "slut",
  "faggot",
  "fag",
  "nigger",
  "nigga",
  "retard",
  "kys",
];

/** Korean has no spaces inside compounds, so these match anywhere in the text. */
const KO_WORDS = [
  "씨발",
  "시발",
  "씨빨",
  "ㅅㅂ",
  "병신",
  "ㅂㅅ",
  "좆",
  "개새끼",
  "지랄",
  "미친놈",
  "미친년",
  "니애미",
  "느금마",
];

const EN_PATTERN = new RegExp(`\\b(${EN_WORDS.join("|")})\\b`, "giu");
const KO_PATTERN = new RegExp(KO_WORDS.join("|"), "gu");

const mask = (word: string) => "*".repeat([...word].length);

/** `text` with every blocked word replaced by asterisks of the same length. */
export function cleanText(text: string): string {
  return text.replace(EN_PATTERN, mask).replace(KO_PATTERN, mask);
}

/** How many distinct players must report a Plaza message before it is hidden for everyone. */
export const REPORTS_TO_HIDE = 3;
