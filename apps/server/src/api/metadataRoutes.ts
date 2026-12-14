import type { ServerResponse } from "node:http";

import {
  CELL_SWAP,
  DEFAULT_SKILL_NUMBERS,
  DOUBLE_CALL,
  EngineError,
  GHOST_CALL,
  NULLIFY,
  WILD_DAUB,
} from "@thebingofi/engine";
import type { SkillMetadataResponse } from "@thebingofi/protocol";
import { decodeEffectType } from "../chain/effectType.ts";
import type { SkillDef } from "../chain/reader.ts";
import { getSkillMeta, liveOpsVersion } from "../liveops/liveOps.ts";
import { HttpError, type RouteContext } from "./httpCommon.ts";

export interface CachedMetadata {
  readonly metadata: SkillMetadataResponse;
  readonly expiresAt: number;
  /** liveOpsVersion() it was built at: a back office edit rebuilds it at once. */
  readonly version: number;
}

// -- metadata (GET /metadata/:id.json) -----------------------------------

/**
 * Where skill artwork lives: the web app's /public (docs/skill-system.mdx's "A
 * premium identity per skill" slots). Override with ASSET_BASE_URL when the
 * web app moves to another domain - the on-chain metadataURI never has to
 * change.
 */
const METADATA_ASSET_BASE_URL = process.env.ASSET_BASE_URL ?? "https://thebingofi.vercel.app/assets/skills";
const METADATA_CACHE_TTL_MS = 5 * 60 * 1000;
const METADATA_CACHE_CONTROL = "public, max-age=300";
/** 64 lowercase hex digits, zero-padded - the ERC-1155 metadata URI {id} substitution convention. */
const HEX_METADATA_ID_RE = /^[0-9a-f]{64}$/;
const DECIMAL_METADATA_ID_RE = /^[0-9]+$/;

/** One sentence per effectType (CLAUDE.md/docs/skill-system.mdx's 5 starter skills) - English, no fallback data available on-chain to derive this from. */
const EFFECT_DESCRIPTIONS: Readonly<Record<string, string>> = {
  [WILD_DAUB]: "The number on this card is marked on your board right away.",
  [DOUBLE_CALL]: "Calls the number on this card for everyone, then you still make your normal call.",
  [GHOST_CALL]: "The number on this card marks only your board, and nobody can call it after that.",
  [CELL_SWAP]: "Moves the number on this card to any cell you pick on your board.",
  [NULLIFY]: "Cancels an opponent's skill and marks the number on this card on your board.",
};

/** "WILD_DAUB" -> "Wild Daub" - generic, so any future effectType still gets a sensible name without a lookup table. */
function humanizeEffectType(effectType: string): string {
  return effectType
    .toLowerCase()
    .split("_")
    .filter((word) => word.length > 0)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
}

/** "WILD_DAUB" -> "wild-daub", for the placeholder asset URLs below. */
function slugifyEffectType(effectType: string): string {
  return effectType.toLowerCase().replace(/_/g, "-");
}

/** Builds the ERC-1155 metadata JSON for one skill (docs/skill-system.mdx's "A premium identity per skill" metadata slots). */
function skillMetadata(skillId: number, def: SkillDef): SkillMetadataResponse {
  const effectType = decodeEffectType(def.effectType);
  const slug = slugifyEffectType(effectType);
  // The back office's presentation for this token id wins field by field (liveops/liveOps.ts).
  const override = getSkillMeta(skillId);
  const featured = override?.featuredNumber ?? DEFAULT_SKILL_NUMBERS[effectType];
  return {
    name: override?.name ?? humanizeEffectType(effectType),
    description:
      override?.description ?? EFFECT_DESCRIPTIONS[effectType] ?? "A special skill effect used during a match.",
    // No video asset yet: animation_url is deliberately omitted rather than
    // pointing to a file that 404s in third-party wallets/marketplaces.
    image: override?.image ?? `${METADATA_ASSET_BASE_URL}/${slug}.png`,
    attributes: [
      { trait_type: "Effect", value: effectType },
      ...(featured === undefined ? [] : [{ trait_type: "Featured Number", value: featured }]),
      { trait_type: "Kind", value: def.kind === 0 ? "Skill" : "Skin" },
      { trait_type: "Rarity", value: def.rarity },
      { trait_type: "Charges", value: def.charges },
      { trait_type: "Max Per Loadout", value: def.maxPerLoadout },
    ],
  };
}

/**
 * Parses a GET /metadata/:id.json path segment (with the ".json" suffix
 * already stripped): either a plain decimal skillId ("1") or a 64-hex-digit
 * lowercase zero-padded id like the ERC-1155 metadata URI {id} substitution
 * ("000...0001") - both resolve to the same skillId. undefined for anything
 * else, or a non-positive/unsafe result.
 */
function parseMetadataId(raw: string): number | undefined {
  let value: number;
  if (HEX_METADATA_ID_RE.test(raw)) {
    value = Number(BigInt(`0x${raw}`));
  } else if (DECIMAL_METADATA_ID_RE.test(raw)) {
    value = Number(raw);
  } else {
    return undefined;
  }
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/** Like sendJson, but for GET /metadata/:id.json's raw (non-enveloped) ERC-1155 response, cacheable by clients/CDNs via Cache-Control. */
function sendMetadata(res: ServerResponse, body: unknown, cacheControl: string): void {
  const payload = JSON.stringify(body);
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": cacheControl,
  });
  res.end(payload);
}

/** GET /metadata/:id.json, the raw (non-enveloped) ERC-1155 metadata. Returns false when the request is not one of these routes. */
export async function metadataRoutes(ctx: RouteContext): Promise<boolean> {
  const { res, method, pathname, resolveSkill, metadataCache } = ctx;
  if (method === "GET" && pathname.startsWith("/metadata/") && pathname.endsWith(".json")) {
    const idPart = pathname.slice("/metadata/".length, -".json".length);
    const skillId = parseMetadataId(idPart);
    if (skillId === undefined) throw new HttpError(400, `Invalid metadata id "${idPart}"`, "INVALID_PAYLOAD");
    if (!resolveSkill) throw new HttpError(503, "Chain not configured - metadata unavailable", "CHAIN_UNAVAILABLE");

    const now = Date.now();
    const cached = metadataCache.get(skillId);
    if (cached && cached.expiresAt > now && cached.version === liveOpsVersion()) {
      sendMetadata(res, cached.metadata, METADATA_CACHE_CONTROL);
      return true;
    }

    // The production resolver is the shared catalog cache (chain/skillService.ts):
    // unknown ids are answered from a recent snapshot, an RPC failure is CHAIN_UNAVAILABLE.
    const def = await resolveSkill(skillId).catch((err: unknown) => {
      if (err instanceof EngineError && err.code === "CHAIN_UNAVAILABLE") {
        throw new HttpError(503, err.message, "CHAIN_UNAVAILABLE");
      }
      throw err;
    });
    if (!def) throw new HttpError(404, `Skill ${skillId} not found`);

    const metadata = skillMetadata(skillId, def);
    metadataCache.set(skillId, { metadata, expiresAt: now + METADATA_CACHE_TTL_MS, version: liveOpsVersion() });
    sendMetadata(res, metadata, METADATA_CACHE_CONTROL);
    return true;
  }

  return false;
}
