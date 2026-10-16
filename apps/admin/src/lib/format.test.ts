import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatDateTime,
  formatDetail,
  formatDuration,
  formatEth,
  formatNumber,
  formatPercent,
  formatSigned,
  ratio,
  relativeTime,
  shortId,
  shortWallet,
} from "./format.ts";

describe("formatEth", () => {
  it("shows a wei string in ETH without rounding", () => {
    assert.equal(formatEth("6666010000000000"), "0.00666601");
    assert.equal(formatEth("0"), "0");
    assert.equal(formatEth("1000000000000000001"), "1.000000000000000001");
  });
});

describe("percent and ratio", () => {
  it("formats 0..1 as a percentage", () => {
    assert.equal(formatPercent(0.4567), "45.7%");
    assert.equal(formatPercent(1), "100.0%");
    assert.equal(formatPercent(0), "0.0%");
    assert.equal(formatPercent(0.12345, 2), "12.35%");
  });

  it("renders null and non-finite as an em dash", () => {
    assert.equal(formatPercent(null), "—");
    assert.equal(formatPercent(Number.NaN), "—");
  });

  it("ratio is null without a denominator", () => {
    assert.equal(ratio(3, 0), null);
    assert.equal(ratio(1, 4), 0.25);
  });
});

describe("numbers", () => {
  it("groups thousands and signs deltas", () => {
    assert.equal(formatNumber(1234567), "1,234,567");
    assert.equal(formatSigned(50), "+50");
    assert.equal(formatSigned(-1200), "-1,200");
    assert.equal(formatSigned(0), "0");
  });
});

describe("formatDuration", () => {
  it("seconds, minutes, hours", () => {
    assert.equal(formatDuration(0), "0s");
    assert.equal(formatDuration(45_400), "45s");
    assert.equal(formatDuration(65_000), "1m 05s");
    assert.equal(formatDuration(3_599_000), "59m 59s");
    assert.equal(formatDuration(3_725_000), "1h 02m");
  });

  it("rejects negative and non-finite", () => {
    assert.equal(formatDuration(-1), "—");
    assert.equal(formatDuration(Number.POSITIVE_INFINITY), "—");
  });
});

describe("dates", () => {
  const now = Date.parse("2026-10-06T12:00:00Z");

  it("formatDateTime is UTC and accepts ISO or epoch ms", () => {
    assert.equal(formatDateTime("2026-10-06T09:05:59Z"), "2026-10-06 09:05 UTC");
    assert.equal(formatDateTime(now), "2026-10-06 12:00 UTC");
    assert.equal(formatDateTime(null), "—");
    assert.equal(formatDateTime("not a date"), "—");
  });

  it("relativeTime buckets", () => {
    assert.equal(relativeTime(now - 20_000, now), "just now");
    assert.equal(relativeTime(now + 60_000, now), "just now");
    assert.equal(relativeTime(now - 5 * 60_000, now), "5m ago");
    assert.equal(relativeTime("2026-10-06T09:00:00Z", now), "3h ago");
    assert.equal(relativeTime(now - 2 * 86_400_000, now), "2d ago");
    assert.equal(relativeTime("2026-08-01T00:00:00Z", now), "2026-08-01");
    assert.equal(relativeTime(null, now), "—");
  });
});

describe("ids", () => {
  it("shortWallet", () => {
    assert.equal(shortWallet("0x1234567890abcdef1234567890abcdef12345678"), "0x1234…5678");
    assert.equal(shortWallet(null), "—");
    assert.equal(shortWallet("0xabc"), "0xabc");
  });

  it("shortId", () => {
    assert.equal(shortId("550e8400-e29b-41d4-a716-446655440000"), "550e8400");
    assert.equal(shortId("42"), "42");
  });

  it("formatDetail", () => {
    assert.equal(formatDetail({}), "—");
    assert.equal(formatDetail(null), "—");
    assert.equal(formatDetail({ rule: "win_rate", n: 12 }), '{"rule":"win_rate","n":12}');
  });
});
