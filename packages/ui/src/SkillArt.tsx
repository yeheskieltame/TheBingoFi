import Image, { type StaticImageData } from "next/image";

import cellSwap from "../assets/skills/cell-swap.webp";
import doubleCall from "../assets/skills/double-call.webp";
import ghostCall from "../assets/skills/ghost-call.webp";
import nullify from "../assets/skills/nullify.webp";
import wildDaub from "../assets/skills/wild-daub.webp";

/** Artwork per on-chain effectType (SkillRegistry.SkillDef.effectType). */
export const SKILL_ART: Readonly<Record<string, StaticImageData>> = {
  WILD_DAUB: wildDaub,
  DOUBLE_CALL: doubleCall,
  GHOST_CALL: ghostCall,
  CELL_SWAP: cellSwap,
  NULLIFY: nullify,
};

/** The bundled artwork URL for an effectType: instant (no metadata round trip), undefined for an unknown effect. */
export function skillArtUrl(effectType: string): string | undefined {
  return SKILL_ART[effectType]?.src;
}

export interface SkillArtProps {
  readonly effectType: string;
  /** Rendered size in CSS pixels (square). */
  readonly size?: number;
  readonly alt?: string;
  readonly className?: string;
  readonly priority?: boolean;
}

/** Square skill artwork for a known effectType; renders nothing for an unknown one so callers can fall back. */
export function SkillArt({ effectType, size = 96, alt = "", className, priority }: SkillArtProps) {
  const src = SKILL_ART[effectType];
  if (!src) return null;
  return <Image src={src} alt={alt} width={size} height={size} className={className} priority={priority} />;
}
