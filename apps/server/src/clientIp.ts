/**
 * The client network behind per-network limits (guest minting in
 * realtime/server.ts, guest Daily plays in api/http.ts).
 */

/**
 * The request header our own edge proxy writes the client IP into. Default
 * X-Forwarded-For (Caddy appends the real peer as the last hop); on Railway
 * set CLIENT_IP_HEADER=x-real-ip, because Railway's edge sets X-Real-IP and
 * doesn't document adding an X-Forwarded-For hop. Never point this at a header
 * the proxy doesn't overwrite: the client could then pick its own network.
 */
export const IP_HEADER = (process.env.CLIENT_IP_HEADER || "x-forwarded-for").toLowerCase();

/**
 * The last hop of the IP_HEADER value, else the socket's peer address,
 * grouped by ipGroup. Undefined for loopback: local dev and playtests are
 * never limited.
 */
export function clientNetwork(forwarded: string | string[] | undefined, peer: string | undefined): string | undefined {
  const header = Array.isArray(forwarded) ? forwarded.at(-1) : forwarded;
  const hop = header?.split(",").at(-1)?.trim();
  const ip = hop || peer;
  if (!ip || /^(127\.|::1$|::ffff:127\.)/.test(ip)) return undefined;
  return ipGroup(ip);
}

/**
 * IPv4 as is; IPv6 by its /64, which is one home or phone network (an ISP
 * hands every customer at least a /64, so the 2^64 addresses inside it are
 * free to rotate through). An IPv4-mapped IPv6 address is its IPv4.
 */
export function ipGroup(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1]!;
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("%")[0]!.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  const prefix = groups.slice(0, 4).map((group) => Number.parseInt(group, 16));
  if (prefix.length < 4 || prefix.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return ip.toLowerCase();
  return `${prefix.map((n) => n.toString(16)).join(":")}::/64`;
}
