/**
 * Role checks for the UI (hide or disable what a role can't do). The server
 * enforces the same rules regardless: viewer reads, admin moderates, owner
 * also manages admins and seasons.
 */

import type { AdminRole } from "@thebingofi/protocol";

export type AdminAction =
  | "player.ban"
  | "player.points"
  | "player.rename"
  | "flag.resolve"
  | "plaza.delete"
  | "club.moderate"
  | "announcement.edit"
  | "admins.manage"
  | "season.create"
  | "quest.edit"
  | "settings.points"
  | "skills.edit"
  | "metrics.exclude";

const RANK: Readonly<Record<AdminRole, number>> = { viewer: 0, admin: 1, owner: 2 };

const REQUIRED: Readonly<Record<AdminAction, AdminRole>> = {
  "player.ban": "admin",
  "player.points": "admin",
  "player.rename": "admin",
  "flag.resolve": "admin",
  "plaza.delete": "admin",
  "club.moderate": "admin",
  "announcement.edit": "admin",
  "admins.manage": "owner",
  "season.create": "owner",
  "quest.edit": "admin",
  "settings.points": "owner",
  "skills.edit": "admin",
  "metrics.exclude": "admin",
};

export const ADMIN_ROLES: readonly AdminRole[] = ["owner", "admin", "viewer"];

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);
}

export function can(role: AdminRole | null | undefined, action: AdminAction): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[REQUIRED[action]];
}
