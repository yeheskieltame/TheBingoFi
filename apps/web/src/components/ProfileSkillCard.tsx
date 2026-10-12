import { skillArtUrl } from "@thebingofi/ui";
import GiltFrame from "@/components/ornament/GiltFrame";
import SkillMedia from "@/components/SkillMedia";
import SkillTierBadge from "@/components/SkillTierBadge";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import { strings } from "@/i18n";
import type { SkillTier } from "@/lib/skillTier";

export interface ProfileSkillCardProps {
  readonly entry: SkillCatalogEntry;
  readonly balance: bigint;
  readonly tier: SkillTier | undefined;
}

/**
 * Dumb: one skill owned by a public profile (docs/social-growth.mdx "shareable
 * public profile ... on-chain skill collection") - art, name, tier, amount owned.
 *
 * Rendered as an art card (not a text row) because this page gets shared
 * outward: the collection needs to look like a collection, not a table.
 */
export default function ProfileSkillCard({ entry, balance, tier }: ProfileSkillCardProps) {
  const locale = useLocale();
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const name = effectNames[entry.effectType] ?? entry.effectType;

  return (
    <li className="group relative flex aspect-[3/4] flex-col justify-end overflow-hidden rounded-2xl bg-card card-lit transition-all hover:-translate-y-1 hover:bg-card-raised">
      {/* A collection tile is ART, so it takes the thin gilt edge and no
          filigree (spec 2026-09-04 §4) - as an OVERLAY, because `.gilt-edge`
          on the tile itself would mask the artwork away. `z-10` lifts the
          hairline over the art and its scrim; the gold ×N badge above it
          keeps its own layer. */}
      <GiltFrame corners={false} className="z-10 rounded-2xl" />
      <SkillMedia
        imageUrl={skillArtUrl(entry.effectType)}
        label={name}
        className="absolute inset-0 h-full w-full transition-transform duration-500 group-hover:scale-105"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-hall-deep via-hall-deep/85 to-transparent"
      />

      {balance > 1n && (
        <span className="absolute right-2 top-2 z-20 rounded-full bg-gold px-2 py-0.5 font-display text-xs font-bold text-hall-deep">
          ×{balance.toString()}
        </span>
      )}

      <div className="relative space-y-1 p-3">
        <h3 className="truncate font-display text-sm font-bold leading-tight text-cream">{name}</h3>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.7rem] text-cream-muted">#{entry.skillId}</span>
          {tier && <SkillTierBadge tier={tier} />}
        </div>
      </div>
    </li>
  );
}
