import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { TIER_BADGE_CLASS, type SkillTier } from "@/lib/skillTier";

export interface SkillTierBadgeProps {
  readonly tier: SkillTier;
}

/**
 * Small colored label naming a skill's scarcity tier (see lib/skillTier.ts).
 * Shared by /market (SkillMarketCard), /clubhouse (PlazaSkillAttachment) and
 * /profile (ProfileSkillCard) so all three read a skill's rarity the same way.
 * Deliberately minimal styling - a HOOK for the UI team to make this feel
 * premium later with a different style per tier, not a finished visual
 * design.
 *
 * Only the CONTAINER follows the HALL language (a pill, in the display face,
 * matching the other chips on a card): the per-tier fills in
 * `TIER_BADGE_CLASS` are SEMANTIC rarity colors and stay as they are, on
 * every surface (spec 2026-09-04 §3).
 */
export default function SkillTierBadge({ tier }: SkillTierBadgeProps) {
  const locale = useLocale();
  const t = strings[locale].market;
  const label = { common: t.tierCommon, uncommon: t.tierUncommon, rare: t.tierRare, superRare: t.tierSuperRare }[tier];

  return (
    <span
      className={`rounded-full px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] ${TIER_BADGE_CLASS[tier]}`}
    >
      {label}
    </span>
  );
}
