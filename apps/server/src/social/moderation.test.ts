import { test } from "node:test";
import assert from "node:assert/strict";

import { cleanText, containsBlockedWord, foldForMatching } from "./moderation.ts";

test("cleanText masks whole English words in any case and leaves look-alikes alone", () => {
  assert.equal(cleanText("what the FUCK was that"), "what the **** was that");
  assert.equal(cleanText("classic scrap Dickens"), "classic scrap Dickens");
  assert.equal(cleanText("gg, shit happens"), "gg, **** happens");
});

test("cleanText masks Korean slurs inside words", () => {
  assert.equal(cleanText("아 씨발 졌다"), "아 ** 졌다");
  assert.equal(cleanText("병신같이"), "**같이");
  assert.equal(cleanText("좋은 게임이었습니다"), "좋은 게임이었습니다");
});

test("the usual dodges still hit: separators, digits, glued words, leetspeak, look-alikes, spacing", () => {
  const masked: readonly (readonly [string, string])[] = [
    ["nigger_squad", "******_squad"],
    ["Fuck_Club", "****_Club"],
    ["Fuck2026", "****2026"],
    ["FuckClub", "****Club"],
    ["fuckyou", "****you"],
    ["_fuck_", "_****_"],
    ["f*ck", "****"],
    ["fvck", "****"],
    ["f u c k", "*******"],
    ["f.u.c.k", "*******"],
    ["fu\u{200B}ck", "*****"],
    ["\u{FF46}\u{FF55}\u{FF43}\u{FF4B}", "****"], // full-width
    ["f\u{446}ck", "****"], // Cyrillic tse
    ["sh1t", "****"],
    ["\u{283}hit", "****"], // IPA esh
    ["shitty", "*****y"],
    ["bitches", "*****es"],
    ["retarded", "******ed"],
    ["assholes", "*******s"],
    ["Hojin bullshit", "Hojin ********"],
    ["씨 발 클럽", "*** 클럽"],
    ["ㅆㅂ", "**"],
    ["씨8", "**"],
    ["씌발", "**"],
    ["개새기", "***"],
    ["개색기", "***"],
    ["존나", "**"],
    ["븅신", "**"],
    ["병1신", "***"],
    ["미친새끼", "****"],
  ];
  for (const [text, expected] of masked) assert.equal(cleanText(text), expected, text);
});

test("innocent words and names that contain a blocked one stay intact", () => {
  const innocent = [
    "신규 스킬 출시발표 언제예요?",
    "서비스 개시발표",
    "출발점이자 시발점이다",
    "시발역에서 만나요",
    "수박씨발라 먹기",
    "도시발전",
    "5시 발표",
    "Dick Van Dyke",
    "Moby Dick is a great book",
    "pussy cat",
    "Scunthorpe",
    "class assess cocktail",
    "Yoshitaka Matsushita",
    "Fukuoka",
    "snigger",
    "fire retardant",
    "shiitake",
    "who reads this",
    "a b c d",
  ];
  for (const text of innocent) {
    assert.equal(cleanText(text), text, text);
    assert.equal(containsBlockedWord(text), false, text);
  }
});

test("foldForMatching reduces a name to the letters a reserved-name check compares", () => {
  assert.equal(foldForMatching("The Bingo-Fi"), "thebingofi");
  assert.equal(foldForMatching("\u{FF21}\u{FF24}\u{FF2D}\u{FF29}\u{FF2E}"), "admin");
  assert.equal(foldForMatching("\u{410}dm1n"), "admin");
});
