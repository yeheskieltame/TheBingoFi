/**
 * Referral links: `app.thebingofi.xyz/?ref=CODE` on any page parks the code
 * (components/SessionProvider.tsx), and the next identity handshake claims it
 * (lib/identity.ts). The server decides whether it counts; any answer is
 * final, so the parked code is dropped once one arrives.
 */
import type { AppSocket } from "@/lib/socket";
import { clearPendingReferral, getPendingReferral, setPendingReferral } from "@/lib/storage";

const CODE_RE = /^[A-Za-z0-9]{4,16}$/;

/** The invite link for a code, on this app's own origin. */
export function referralLink(origin: string, code: string): string {
  return `${origin}/?ref=${encodeURIComponent(code)}`;
}

/** Parks a well-formed `ref` from a query string. */
export function capturePendingReferral(search: string): void {
  const code = new URLSearchParams(search).get("ref")?.trim();
  if (code && CODE_RE.test(code)) setPendingReferral(code);
}

/** Claims the parked code on a socket that has finished identity:hello. */
export function claimPendingReferral(socket: AppSocket): void {
  const code = getPendingReferral();
  if (!code) return;
  socket.emit("referral:claim", { code }, (res) => {
    if (res.ok) clearPendingReferral();
  });
}
