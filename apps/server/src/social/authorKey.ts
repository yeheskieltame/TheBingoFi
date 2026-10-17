import { createHash } from "node:crypto";

export function authorKey(accountId: string): string {
  return createHash("sha256").update(`author:${accountId}`).digest("base64url").slice(0, 16);
}
