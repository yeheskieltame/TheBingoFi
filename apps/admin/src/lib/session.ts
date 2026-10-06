/** The signed-in operator's session, persisted in sessionStorage (one tab, gone on close). */

import type { AdminMeResponse, AdminSessionResponse } from "@thebingofi/protocol";

import { isAdminRole } from "./permissions.ts";

export type AdminSession = AdminSessionResponse;

export const SESSION_KEY = "thebingofi.admin.session";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** A stored session, or null when missing, malformed or expired. */
export function parseSession(raw: string | null, now: number = Date.now()): AdminSession | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { token, wallet, role, expiresAt } = value as Record<string, unknown>;
  if (typeof token !== "string" || token === "") return null;
  if (typeof wallet !== "string" || wallet === "") return null;
  if (!isAdminRole(role)) return null;
  if (typeof expiresAt !== "string") return null;
  const expires = Date.parse(expiresAt);
  if (Number.isNaN(expires) || expires <= now) return null;
  return { token, wallet, role, expiresAt };
}

export function loadSession(storage: StorageLike | undefined, now: number = Date.now()): AdminSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    const session = parseSession(raw, now);
    if (session === null && raw !== null) storage.removeItem(SESSION_KEY);
    return session;
  } catch {
    return null;
  }
}

export function saveSession(storage: StorageLike | undefined, session: AdminSession | null): void {
  if (!storage) return;
  try {
    if (session === null) storage.removeItem(SESSION_KEY);
    else storage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage blocked: the session still lives in memory for this page.
  }
}

/** Applies GET /admin/me (the role may have changed since login). Same reference when nothing changed. */
export function applyMe(session: AdminSession, me: AdminMeResponse): AdminSession {
  if (session.role === me.role && session.wallet === me.wallet) return session;
  return { ...session, role: me.role, wallet: me.wallet };
}

export function sameWallet(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
