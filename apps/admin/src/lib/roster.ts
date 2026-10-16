/**
 * A seeded player roster (BIN-10's prod seeding writes an address-only copy:
 * a JSON array of members) turned into metrics exclusion entries. Each member
 * gives its wallet (`address` / `wallet`) and/or its `accountId` once it has
 * played. A file that still carries private keys (`pk`) is refused outright:
 * keys never belong in a web page, even one that would not send them.
 */

import type { AdminExclusionEntry } from "@thebingofi/protocol";

import { isAccountId, isWalletAddress, MAX_EXCLUSION_LABEL_LENGTH, type Parsed } from "./validate.ts";

/** The server takes at most this many entries per import. */
export const MAX_ROSTER_ENTRIES = 500;

/** What the server refuses in a label: control and invisible bidi/zero-width characters. */
const HIDDEN_CHARS_RE = /[\p{Cc}​‎‏‪-‮⁦-⁩﻿]/gu;

export interface RosterImport {
  readonly entries: readonly AdminExclusionEntry[];
  readonly members: number;
  readonly wallets: number;
  readonly accountIds: number;
  /** Members with neither a wallet nor an account id. */
  readonly skipped: number;
}

/** "<prefix> · <name>", cleaned and cut to the server's 64 characters without splitting a character. */
export function exclusionLabel(prefix: string, name?: string): string {
  const clean = (text: string) => text.replace(HIDDEN_CHARS_RE, "").replace(/\s+/g, " ").trim();
  const full = [clean(prefix), clean(name ?? "")].filter(Boolean).join(" · ");
  let label = "";
  for (const char of full) {
    if (label.length + char.length > MAX_EXCLUSION_LABEL_LENGTH) break;
    label += char;
  }
  return label.trim();
}

const text = (value: unknown): string | undefined => (typeof value === "string" ? value.trim() : undefined);

function walletOf(member: Record<string, unknown>): string | undefined {
  const given = text(member.address) ?? text(member.wallet);
  return given !== undefined && isWalletAddress(given) ? given.toLowerCase() : undefined;
}

const carriesSecrets = (item: unknown): boolean =>
  typeof item === "object" && item !== null && ("pk" in item || "privateKey" in item || "token" in item);

export function parseRoster(input: string, prefix: string): Parsed<RosterImport> {
  if (exclusionLabel(prefix) === "") return { ok: false, error: "Label is required." };
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    return { ok: false, error: "That is not valid JSON." };
  }
  if (!Array.isArray(data)) return { ok: false, error: "Expected a JSON array of roster members." };
  if (data.some(carriesSecrets)) {
    return {
      ok: false,
      error: "This file holds private keys or tokens. Import the address-only roster (*.addresses.json) instead.",
    };
  }

  const entries: AdminExclusionEntry[] = [];
  let wallets = 0;
  let accountIds = 0;
  for (const item of data) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const member = item as Record<string, unknown>;
    const wallet = walletOf(member);
    const id = text(member.accountId);
    const accountId = id !== undefined && isAccountId(id) ? id.toLowerCase() : undefined;
    if (wallet === undefined && accountId === undefined) continue;
    if (wallet) wallets += 1;
    if (accountId) accountIds += 1;
    entries.push({
      ...(wallet ? { wallet } : {}),
      ...(accountId ? { accountId } : {}),
      label: exclusionLabel(prefix, text(member.name) ?? text(member.nickname)),
    });
  }
  if (entries.length === 0) {
    return { ok: false, error: "No member has an address or an account id." };
  }
  if (entries.length > MAX_ROSTER_ENTRIES) {
    return { ok: false, error: `At most ${MAX_ROSTER_ENTRIES} members per import; this file has ${entries.length}.` };
  }
  return {
    ok: true,
    value: { entries, members: data.length, wallets, accountIds, skipped: data.length - entries.length },
  };
}
