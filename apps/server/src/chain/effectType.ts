/**
 * Decodes an on-chain `effectType` (Solidity `bytes32` on
 * `SkillRegistry.SkillDef`, see contracts/src/SkillRegistry.sol) into the
 * plain ASCII identifier used everywhere off-chain: the engine's skill
 * string constants (WILD_DAUB/DOUBLE_CALL/GHOST_CALL/CELL_SWAP/NULLIFY, see
 * packages/engine/src/engine/skills.ts) and the protocol wire format
 * (skill:use's `effectType`, see @thebingofi/protocol).
 *
 * viem decodes a Solidity `bytes32` ABI output as a `0x`-prefixed 64-hex-char
 * string, right-padded with zero bytes (e.g. `WILD_DAUB` becomes
 * `0x57494c445f4441554200...00`) - never as UTF-8. Every reader of
 * chain/reader.ts's `SkillDef.effectType` (chain.integration.test.ts's own
 * `getCatalog` assertion confirms `SkillDef.effectType` is deliberately kept
 * RAW, matching the real on-chain encoding one-for-one) MUST decode through
 * this function before comparing it against an engine string constant or
 * putting it on the wire - see ./catalogCache.ts (every cached snapshot is
 * decoded), ./reader.ts's verifyCatalogRules and api/http.ts's metadata route.
 *
 * Already-decoded strings (unit-test fixtures, or any future non-hex
 * effectType) pass through unchanged, so this is always safe to call even
 * when the caller doesn't know whether decoding already happened.
 */
export function decodeEffectType(effectType: string): string {
  if (!effectType.startsWith("0x")) return effectType;
  return Buffer.from(effectType.slice(2), "hex").toString("utf8").replace(/\0+$/, "");
}
