/** Display formatting. Pure and deterministic (UTC, en-US), so it tests without a clock. */

import { formatEther } from "viem";

export const EMPTY = "—";

/** A wei amount (decimal string, as the API sends it) in ETH, exact: "0.00666601". */
export function formatEth(wei: string): string {
  return formatEther(BigInt(wei));
}

/** part / total, or null when there is nothing to divide by. */
export function ratio(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

/** 0..1 as a percentage ("45.7%"); null renders as an em dash. */
export function formatPercent(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return EMPTY;
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

/** "+50" / "-20" / "0". */
export function formatSigned(value: number): string {
  return value > 0 ? `+${formatNumber(value)}` : formatNumber(value);
}

/** "45s", "3m 05s", "1h 02m". */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return EMPTY;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m ${String(totalSeconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function toMs(at: string | number): number {
  return typeof at === "number" ? at : Date.parse(at);
}

/** "2026-10-06 14:05 UTC". Accepts ISO 8601 or epoch ms. */
export function formatDateTime(at: string | number | null): string {
  if (at === null) return EMPTY;
  const ms = toMs(at);
  if (Number.isNaN(ms)) return EMPTY;
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** "just now", "5m ago", "3h ago", "2d ago"; past 30 days the date. Future times read as "just now". */
export function relativeTime(at: string | number | null, now: number = Date.now()): string {
  if (at === null) return EMPTY;
  const ms = toMs(at);
  if (Number.isNaN(ms)) return EMPTY;
  const minutes = Math.floor(Math.max(0, now - ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days <= 30) return `${days}d ago`;
  return new Date(ms).toISOString().slice(0, 10);
}

/** "0x1234…abcd". */
export function shortWallet(wallet: string | null): string {
  if (!wallet) return EMPTY;
  return wallet.length <= 12 ? wallet : `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
}

/** First block of a UUID-like id. */
export function shortId(id: string): string {
  return id.length <= 8 ? id : id.slice(0, 8);
}

/** Compact one-line JSON for flag and audit details; empty objects render as an em dash. */
export function formatDetail(detail: Readonly<Record<string, unknown>> | null | undefined): string {
  if (!detail || Object.keys(detail).length === 0) return EMPTY;
  try {
    return JSON.stringify(detail);
  } catch {
    return EMPTY;
  }
}
