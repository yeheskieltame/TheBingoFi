/** Boundary validation for the back office: no database, no server. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { POINTS_CONFIG } from "@thebingofi/engine/points";
import { exampleQuests } from "@thebingofi/engine/quest";

import {
  AdminHttpError,
  decodeSerialCursor,
  decodeTimeCursor,
  encodeTimeCursor,
  escapeLike,
  MAX_POINTS_ADJUST,
  requireObject,
  requireSeasonId,
  requireSerialId,
  requireUuid,
  requireWallet,
  validateAdminAdd,
  validateAnnouncement,
  validatePointsConfig,
  validateQuestSave,
  validateFlagResolve,
  validateFlagStatusFilter,
  validateLogin,
  validateNickname,
  validatePointsAdjust,
  validateClubRename,
  validateExclusionAdd,
  validateMetricsDays,
  validateQuery,
  validateReason,
  validateSeasonCreate,
} from "./validate.ts";

const UUID = "0b8f3c2e-6a1d-4f7e-9c35-2d4b8e1f0a67";

function throwsCode(fn: () => unknown, code: string, label?: string): void {
  assert.throws(fn, (err: unknown) => err instanceof AdminHttpError && err.code === code && err.status === 400, label);
}

test("requireObject rejects non-objects and arrays", () => {
  for (const body of [undefined, null, 1, "x", [1]]) throwsCode(() => requireObject(body), "INVALID_PAYLOAD");
  assert.deepEqual(requireObject({ a: 1 }), { a: 1 });
});

test("ids: uuids are lowercased, serial ids are positive integers, season ids follow the pattern", () => {
  assert.equal(requireUuid(UUID.toUpperCase(), "id"), UUID);
  throwsCode(() => requireUuid("not-a-uuid", "id"), "INVALID_PAYLOAD");
  assert.equal(requireSerialId("42", "flag id"), "42");
  for (const bad of ["0", "-1", "1.5", "abc", "1".repeat(19)]) {
    throwsCode(() => requireSerialId(bad, "flag id"), "INVALID_PAYLOAD", bad);
  }
  assert.equal(requireSeasonId("S2_spring-26"), "S2_spring-26");
  for (const bad of ["", "S 2", "x".repeat(17), "S2!"]) throwsCode(() => requireSeasonId(bad), "INVALID_PAYLOAD", bad);
});

test("wallets are 20-byte hex, lowercased", () => {
  assert.equal(requireWallet(`0x${"AB".repeat(20)}`), `0x${"ab".repeat(20)}`);
  for (const bad of [undefined, 1, "0x123", `${"a".repeat(40)}`, `0x${"g".repeat(40)}`]) {
    throwsCode(() => requireWallet(bad), "INVALID_PAYLOAD", String(bad));
  }
});

test("validateNickname keeps the game's rule and code", () => {
  assert.equal(validateNickname("  Kiel  "), "Kiel");
  const cases: unknown[] = [undefined, 5, "   ", "x".repeat(25), "a\u202Eb", "a\u200Bb", "a\nb"];
  for (const bad of cases) {
    assert.throws(
      () => validateNickname(bad),
      (err: unknown) => err instanceof AdminHttpError && err.code === "INVALID_NICKNAME",
      JSON.stringify(bad),
    );
  }
});

test("reasons are required, trimmed and capped", () => {
  assert.equal(validateReason("  spam  "), "spam");
  for (const bad of [undefined, "", "   ", "x".repeat(201), "a\u0000b"]) {
    throwsCode(() => validateReason(bad), "INVALID_PAYLOAD", JSON.stringify(bad));
  }
});

test("points adjust: a non-zero integer within the cap, with a reason", () => {
  assert.deepEqual(validatePointsAdjust({ delta: -5, reason: "refund" }), { delta: -5, reason: "refund" });
  const bad: unknown[] = [
    { delta: 0, reason: "x" },
    { delta: 1.5, reason: "x" },
    { delta: "5", reason: "x" },
    { delta: MAX_POINTS_ADJUST + 1, reason: "x" },
    { delta: Number.NaN, reason: "x" },
    { delta: 5 },
    { delta: 5, reason: " " },
  ];
  for (const body of bad) throwsCode(() => validatePointsAdjust(body), "INVALID_PAYLOAD", JSON.stringify(body));
});

test("flag status: resolve takes dismissed/actioned; the list filter also takes open or nothing", () => {
  assert.equal(validateFlagResolve({ status: "dismissed" }), "dismissed");
  throwsCode(() => validateFlagResolve({ status: "open" }), "INVALID_PAYLOAD");
  assert.equal(validateFlagStatusFilter(null), null);
  assert.equal(validateFlagStatusFilter(""), null);
  assert.equal(validateFlagStatusFilter("open"), "open");
  throwsCode(() => validateFlagStatusFilter("closed"), "INVALID_PAYLOAD");
});

test("season create: id pattern and a name", () => {
  assert.deepEqual(validateSeasonCreate({ id: "S2", name: " Season 2 " }), { id: "S2", name: "Season 2" });
  throwsCode(() => validateSeasonCreate({ id: "S/2", name: "x" }), "INVALID_PAYLOAD");
  throwsCode(() => validateSeasonCreate({ id: "S2", name: "" }), "INVALID_PAYLOAD");
});

test("admin add: role admin or viewer only", () => {
  const wallet = `0x${"c".repeat(40)}`;
  assert.deepEqual(validateAdminAdd({ wallet, role: "viewer" }), { wallet, role: "viewer" });
  throwsCode(() => validateAdminAdd({ wallet, role: "owner" }), "INVALID_PAYLOAD");
  throwsCode(() => validateAdminAdd({ wallet: "0x1", role: "admin" }), "INVALID_PAYLOAD");
});

test("announcement: both languages required and capped", () => {
  assert.deepEqual(validateAnnouncement({ textEn: " Hi ", textKo: "안녕" }), { textEn: "Hi", textKo: "안녕" });
  throwsCode(() => validateAnnouncement({ textEn: "Hi" }), "INVALID_PAYLOAD");
  throwsCode(() => validateAnnouncement({ textEn: "x".repeat(281), textKo: "x" }), "INVALID_PAYLOAD");
});

test("quest save: every exampleQuest round-trips; bad ids, event types and targets are refused", () => {
  for (const [sort, quest] of exampleQuests.entries()) {
    assert.deepEqual(validateQuestSave({ quest, active: true, sort }), { quest, active: true, sort });
  }
  const base = { quest: exampleQuests[0], active: true, sort: 0 };
  throwsCode(() => validateQuestSave({ ...base, quest: { ...exampleQuests[0], id: "Bad Id" } }), "INVALID_PAYLOAD");
  throwsCode(() => validateQuestSave({ ...base, quest: { ...exampleQuests[0], eventType: "x" } }), "INVALID_PAYLOAD");
  throwsCode(() => validateQuestSave({ ...base, quest: { ...exampleQuests[0], target: 0 } }), "INVALID_PAYLOAD");
  throwsCode(
    () => validateQuestSave({ ...base, quest: { ...exampleQuests[0], title: { en: "x" } } }),
    "INVALID_PAYLOAD",
  );
  throwsCode(() => validateQuestSave({ ...base, active: "yes" }), "INVALID_PAYLOAD");
});

test("quest save: a filter that can never match the quest's event type is refused", () => {
  const save = (eventType: string, filter: unknown) =>
    validateQuestSave({ quest: { ...exampleQuests[0], eventType, filter }, active: true, sort: 0 });
  throwsCode(() => save("match_played", { effectType: "WILD_DAUB" }), "INVALID_PAYLOAD");
  throwsCode(() => save("match_played", { minBotLevel: 3 }), "INVALID_PAYLOAD");
  throwsCode(() => save("match_won", { anyLineIndexIn: [10] }), "INVALID_PAYLOAD");
  throwsCode(() => save("skill_used", { effectType: "NOT_A_SKILL" }), "INVALID_PAYLOAD");
  assert.deepEqual(save("skill_used", { effectType: "NULLIFY" }).quest.filter, { effectType: "NULLIFY" });
  assert.deepEqual(save("match_won", { minBotLevel: 3 }).quest.filter, { minBotLevel: 3 });
  assert.deepEqual(save("line_completed", { anyLineIndexIn: [10, 11] }).quest.filter, { anyLineIndexIn: [10, 11] });
});

test("quest save: an unknown filter key is refused by name, not dropped", () => {
  const save = (filter: unknown) =>
    validateQuestSave({ quest: { ...exampleQuests[0], eventType: "match_won", filter }, active: true, sort: 0 });
  assert.throws(() => save({ minBotLevel: 3, botLevel: 5 }), /filter\.botLevel/);
  assert.throws(() => save({ mode: "ranked" }), /filter\.mode/);
});

test("points settings: POINTS_CONFIG round-trips; winVsBot needs 10 values; divisor at least 1", () => {
  assert.deepEqual(validatePointsConfig(POINTS_CONFIG), POINTS_CONFIG);
  throwsCode(() => validatePointsConfig({ ...POINTS_CONFIG, winVsBot: [1, 2] }), "INVALID_PAYLOAD");
  throwsCode(() => validatePointsConfig({ ...POINTS_CONFIG, dailyChallengeDivisor: 0 }), "INVALID_PAYLOAD");
  throwsCode(() => validatePointsConfig({ ...POINTS_CONFIG, matchPlayed: 1.5 }), "INVALID_PAYLOAD");
});

test("login body: message and hex signature", () => {
  assert.deepEqual(validateLogin({ message: "m", signature: "0xabcd" }), { message: "m", signature: "0xabcd" });
  for (const body of [
    { message: "", signature: "0xab" },
    { message: "m", signature: "abcd" },
    { message: "m", signature: "0xabc" },
    { message: "m".repeat(2049), signature: "0xab" },
  ]) {
    throwsCode(() => validateLogin(body), "INVALID_PAYLOAD", JSON.stringify(body).slice(0, 40));
  }
});

test("search query: trimmed, empty is no filter, capped", () => {
  assert.equal(validateQuery(null), null);
  assert.equal(validateQuery("   "), null);
  assert.equal(validateQuery(" kiel "), "kiel");
  throwsCode(() => validateQuery("x".repeat(65)), "INVALID_PAYLOAD");
  throwsCode(() => validateQuery("a\u0000b"), "INVALID_PAYLOAD", "Postgres can't hold NUL");
  assert.equal(validateQuery("a‮b"), "a‮b", "an RTL override stays searchable");
});

test("club rename: the game's club name and tag rules", () => {
  assert.deepEqual(validateClubRename({ name: "  Kind   Name ", tag: "kind" }), { name: "Kind Name", tag: "KIND" });
  throwsCode(() => validateClubRename({ name: "shit squad", tag: "OK" }), "INVALID_CLUB_NAME");
  throwsCode(() => validateClubRename({ name: "Fine", tag: "TOOLONG" }), "INVALID_CLUB_NAME");
  throwsCode(() => validateClubRename(null), "INVALID_PAYLOAD");
});

test("escapeLike escapes wildcards and the escape character", () => {
  assert.equal(escapeLike("50%_off\\"), "50\\%\\_off\\\\");
});

test("cursors round-trip and reject garbage", () => {
  const cursor = encodeTimeCursor("1759752000123456", UUID);
  assert.deepEqual(decodeTimeCursor(cursor), { micros: "1759752000123456", id: UUID });
  assert.equal(decodeTimeCursor(null), null);
  assert.equal(decodeTimeCursor(""), null);
  for (const bad of ["abc", `1.${"x".repeat(36)}`, `-1.${UUID}`, UUID]) {
    throwsCode(() => decodeTimeCursor(bad), "INVALID_PAYLOAD", bad);
  }
  assert.equal(decodeSerialCursor("17"), "17");
  assert.equal(decodeSerialCursor(null), null);
  throwsCode(() => decodeSerialCursor("0"), "INVALID_PAYLOAD");
});

test("metrics window: 1, 7 or 30 days, 7 by default", () => {
  assert.equal(validateMetricsDays(null), 7);
  assert.equal(validateMetricsDays(""), 7);
  assert.equal(validateMetricsDays("1"), 1);
  assert.equal(validateMetricsDays("30"), 30);
  for (const bad of ["2", "07", "-7", "7.0", "all"]) throwsCode(() => validateMetricsDays(bad), "INVALID_PAYLOAD", bad);
});

test("exclusion entries: each key becomes a row, lowercased, a repeated key kept once", () => {
  assert.deepEqual(
    validateExclusionAdd({
      entries: [
        { wallet: `0x${"AB".repeat(20)}`, accountId: UUID.toUpperCase(), label: "  Seed  " },
        { accountId: UUID, label: "again" },
        { wallet: `0x${"cd".repeat(20)}`, label: "Team" },
      ],
    }),
    [
      { wallet: `0x${"ab".repeat(20)}`, accountId: null, label: "Seed" },
      { wallet: null, accountId: UUID, label: "Seed" },
      { wallet: `0x${"cd".repeat(20)}`, accountId: null, label: "Team" },
    ],
  );
  for (const bad of [
    null,
    {},
    { entries: [] },
    { entries: "x" },
    { entries: [null] },
    { entries: [{ label: "no key" }] },
    { entries: [{ wallet: "0x12", label: "x" }] },
    { entries: [{ accountId: 7, label: "x" }] },
    { entries: [{ wallet: `0x${"a".repeat(40)}` }] },
    { entries: [{ wallet: `0x${"a".repeat(40)}`, label: "x".repeat(65) }] },
    { entries: Array.from({ length: 501 }, () => ({ wallet: `0x${"a".repeat(40)}`, label: "x" })) },
  ]) {
    throwsCode(() => validateExclusionAdd(bad), "INVALID_PAYLOAD", JSON.stringify(bad)?.slice(0, 60));
  }
});
