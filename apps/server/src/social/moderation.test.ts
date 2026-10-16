import { test } from "node:test";
import assert from "node:assert/strict";

import { cleanText, containsBlockedWord, containsReservedName } from "./moderation.ts";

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

test("round-2 dodges hit: slurs in leetspeak, 1 or | or I for l, and the words that were missing", () => {
  for (const text of [
    "ni99er",
    "ni66a",
    "kike club",
    "fuq club",
    "Phuck Club",
    "Rape Club",
    "r4pe club",
    "kill yourself",
    "killyourself",
    "go kill urself",
    "Nazi Club",
    "Hitler Youth",
    "\u{3148}\u{AC19}\u{C740}", // compatibility jamo + 같은
    "\u{3148}\u{3134}",
    "Hojin bu11shit",
    "Hojin bu11sh1t",
    "bu||shit",
    "buIIshit",
    "s1ut_r2",
    "Assho1e",
  ]) {
    assert.equal(containsBlockedWord(text), true, text);
  }
  assert.equal(cleanText("total bu11shit"), "total ********");
  assert.equal(cleanText("you s1ut"), "you ****");
  assert.equal(cleanText("you assho1e"), "you *******");
});

test("their innocent neighbours stay intact", () => {
  for (const text of [
    "grapes and drapes",
    "my therapist",
    "rapeseed oil",
    "Rapee",
    "Phuket trip",
    "Phúc",
    "salut",
    "Lily",
    "llama",
    "Bill",
    "I killed it",
    "kill the boss",
    "skill yourself up",
    "Kiki",
    "Nazih",
    "11 calls, 1 line left",
    "같은 팀",
    "\u{3131}\u{3131}",
  ]) {
    assert.equal(containsBlockedWord(text), false, text);
  }
});

test("containsReservedName: staff words anywhere as whole words, the bot label and the brand, in any disguise", () => {
  for (const text of [
    "\u{FF21}\u{FF24}\u{FF2D}\u{FF29}\u{FF2E}", // full-width
    "\u{410}dm1n", // Cyrillic A
    "Official Admin",
    "KimAdmin",
    "Admin2",
    "4dmin",
    "GM Kim",
    "gm_kim",
    "GM2",
    "Mod Team",
    "5taff",
    "Bot Lv10",
    "봇 Lv10",
    "봇Lv5",
    "봇 레벨10",
    "관리자입니다",
    "운영팀",
    "BingoFi Support",
    "The Bingo Fi",
  ]) {
    assert.equal(containsReservedName(text), true, text);
  }
  for (const text of ["Admiral", "Gmail", "Badminton Pro", "Staffordshire", "Officially Cute", "Bingo Fiona", "로봇"]) {
    assert.equal(containsReservedName(text), false, text);
  }
});
