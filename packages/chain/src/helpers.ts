import { giwaSepolia } from "./chain.ts";

/** `0x1234…abcd` — short display form for an address. */
export function truncateAddress(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function explorerAddressUrl(address: string): string {
  return `${giwaSepolia.blockExplorers.default.url}/address/${address}`;
}

export function explorerTxUrl(hash: string): string {
  return `${giwaSepolia.blockExplorers.default.url}/tx/${hash}`;
}

/**
 * Decodes a Solidity `bytes32` packed from an ASCII string (for example
 * `bytes32("WILD_DAUB")`, see SkillRegistry.SkillDef.effectType) back into a
 * plain string: hex-decode, then stop at the first NUL padding byte. Anything
 * that is not a hex string is echoed back unchanged rather than decoded into
 * garbage - callers render the result directly.
 */
export function decodeEffectType(raw: string): string {
  try {
    const hex = raw.startsWith("0x") ? raw.slice(2) : raw;
    const bytes = hex.match(/.{1,2}/g) ?? [];
    let out = "";
    for (const byte of bytes) {
      const code = parseInt(byte, 16);
      if (Number.isNaN(code)) return raw;
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out || raw;
  } catch {
    return raw;
  }
}
