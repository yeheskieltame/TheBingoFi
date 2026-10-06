import { ensureIdentity } from "@/lib/identity";
import { getSessionSnapshot } from "@/lib/sessionStore";
import { getSocket } from "@/lib/socket";

/** How long a caller waits for the identity handshake before falling back to the stored token. */
const IDENTITY_TIMEOUT_MS = 8_000;

/**
 * The bearer token for authenticated HTTP routes (/daily/play, /points/me). The socket
 * handshake validates the active session's token, or mints a guest one for a fresh
 * browser (HTTP never creates accounts), so a rotated or dead token is replaced before
 * it can 401. The socket is left open, like SessionProvider's sign-in.
 */
export async function activeSessionToken(): Promise<string | undefined> {
  const socket = getSocket();
  if (!socket.connected) socket.connect();
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), IDENTITY_TIMEOUT_MS));
  const identity = await Promise.race([ensureIdentity(socket), timeout]).catch(() => null);
  return identity?.token ?? getSessionSnapshot().active.slot?.token;
}
