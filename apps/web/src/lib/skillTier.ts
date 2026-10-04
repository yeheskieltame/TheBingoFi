/**
 * Scarcity "tier" derived from a skill's on-chain `maxSupply` (Marketplace
 * sale) - docs/skill-system.mdx's "A premium identity per skill": rarer skills should
 * *feel* rarer in the UI. Purely a presentational bucketing, not an on-chain
 * concept (no contract field named "tier") - see contracts/README.md's
 * seeded catalog (5 skills, maxSupply 10..1000) for the thresholds this
 * mirrors.
 *
 * Shared by /market (SkillMarketCard), /clubhouse (PlazaSkillAttachment, the
 * `kind: "skill"` card attached to chat messages) and /profile
 * (ProfileSkillCard) so all three surfaces classify the same skillId the
 * same way.
 */
export type SkillTier = "common" | "uncommon" | "rare" | "superRare";

export function tierForMaxSupply(maxSupply: bigint): SkillTier {
  if (maxSupply <= 10n) return "superRare";
  if (maxSupply <= 100n) return "rare";
  if (maxSupply <= 500n) return "uncommon";
  return "common";
}

/**
 * Tailwind classes for the small tier label - see SkillTierBadge.tsx and each
 * page's skill card component.
 */
export const TIER_BADGE_CLASS: Record<SkillTier, string> = {
  common: "bg-slate-800 text-slate-300",
  uncommon: "bg-emerald-900/60 text-emerald-300",
  rare: "bg-indigo-900/60 text-indigo-300",
  superRare: "bg-amber-900/60 text-amber-300",
};
