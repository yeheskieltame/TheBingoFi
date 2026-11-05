import { test } from "node:test";
import assert from "node:assert/strict";

import { checkNickname, stripInvisible, validateNickname } from "./nickname.ts";

function rejects(value: unknown, why: RegExp) {
  const result = checkNickname(value);
  assert.ok("error" in result, `${JSON.stringify(value)} should be refused, got ${JSON.stringify(result)}`);
  assert.match(result.error, why, JSON.stringify(value));
}

test("Korean, Latin, Cyrillic, accented and emoji names pass, trimmed with inner spaces collapsed", () => {
  for (const name of [
    "Minjun",
    "김민준",
    "김민준\u{1F389}",
    "\u{1F469}\u{200D}\u{1F4BB} coder",
    "\u{2764}\u{FE0F} love",
  ]) {
    assert.equal(validateNickname(name), name);
  }
  for (const name of ["1\u{FE0F}\u{20E3}", "Иван", "José", "Nguyễn", "สมชาย", "O'Brien", "Echo 50%", "Dick Van Dyke"]) {
    assert.equal(validateNickname(name), name);
  }
  assert.equal(validateNickname("  Theo   fr  "), "Theo fr");
  assert.equal(validateNickname("\u{1F600}".repeat(24)), "\u{1F600}".repeat(24), "24 emoji are 24 characters");
  rejects("\u{1F600}".repeat(25), /at most 24/);
  rejects("x".repeat(25), /at most 24/);
  rejects("   ", /empty/);
  rejects(42, /string/);
});

test("NUL, newlines and other control characters are refused (one used to void a whole match record)", () => {
  for (const name of ["Theo\u{0}", "Gr\u{0}ief", "Eve\n\t<script>", "a\u{7}b", "bad\u{D800}"]) {
    rejects(name, /control or invisible/);
  }
  assert.throws(
    () => validateNickname("Theo\u{0}"),
    (err: unknown) => (err as { code?: string }).code === "INVALID_NICKNAME",
  );
});

test("zero-width, bidi and blank-looking names are refused", () => {
  const invisible = [
    "Lucas\u{200B}_wi", // zero-width space
    "\u{202E}iw_sacuL", // RTL override
    "\u{200C}x", // ZWNJ
    "\u{200D}", // ZWJ on its own
    "a\u{61C}b", // Arabic letter mark
    "a\u{180E}b", // Mongolian vowel separator
    "\u{AD}\u{AD}", // soft hyphen
    "\u{2060}\u{2060}", // word joiner
    "\u{34F}\u{34F}", // combining grapheme joiner
    "\u{3164}", // Hangul filler
    "\u{115F}\u{115F}", // Hangul choseong filler
    "\u{1160}", // Hangul jungseong filler
    "\u{FFA0}", // half-width Hangul filler
    "\u{2800}\u{2800}", // Braille blank
    "\u{1D159}\u{1D159}", // musical symbol null notehead (renders blank)
    "Mapo Night Owls\u{3164}",
  ];
  for (const name of invisible) rejects(name, /control or invisible/);
  rejects(`Z${"\u{301}".repeat(23)}`, /combining marks/);
  rejects("\u{301}\u{301}", /visible/);
  rejects("Map\u{43E}", /mix Latin/);
});

test("names that pose as the game or its bots are reserved, in any case or spacing", () => {
  for (const name of [
    "Bot Lv10",
    "bot lv3",
    "B0T Lv1",
    "BotLv5",
    "Admin",
    "admin_kim",
    "Moderator",
    "TheBingoFi",
    "The Bingo Fi",
    "Real TheBingoFi",
  ]) {
    rejects(name, /reserved/);
  }
  for (const name of ["Botanist", "Lv10 Bot fan", "Adele"]) assert.equal(validateNickname(name), name);
});

test("staff-looking names are reserved anywhere in the name, as whole words, in English and Korean", () => {
  for (const name of [
    "Official Admin",
    "Game Admin",
    "Real Moderator",
    "Mod Team",
    "Support Team",
    "GM Kim",
    "Kim GM",
    "Staff",
    "Bingo Staff",
    "관리자",
    "운영자",
    "운영팀",
    "봇 Lv10",
    "봇 레벨10",
    "Bot Level 10",
    "BingoFi Support",
  ]) {
    rejects(name, /reserved/);
  }
  for (const name of ["Admiral", "Gmail Fan", "Badminton Pro", "Officially Cute", "Bot", "Moderate Kim", "관리"]) {
    assert.equal(validateNickname(name), name);
  }
});

test("blocked words are refused in nicknames", () => {
  for (const name of ["fuck_you", "Hojin bullshit", "씨발놈", "fucking idiot", "f u c k"])
    rejects(name, /blocked word/);
});

test("the back office (trusted) may use reserved names but not invisible ones", () => {
  assert.deepEqual(checkNickname("TheBingoFi Admin", true), { nickname: "TheBingoFi Admin" });
  assert.ok("error" in checkNickname("\u{3164}\u{3164}", true));
});

test("stripInvisible keeps emoji glue and what the caller keeps", () => {
  assert.equal(stripInvisible("a\u{0}b\u{200B}c\nd", "\n"), "abc\nd");
  assert.equal(stripInvisible("\u{1F469}\u{200D}\u{1F4BB}"), "\u{1F469}\u{200D}\u{1F4BB}");
  assert.equal(stripInvisible("x\u{200D}y"), "xy");
});
