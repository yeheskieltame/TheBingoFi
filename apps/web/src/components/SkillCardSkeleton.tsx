/**
 * Dumb: placeholder for a single catalog card while on-chain data (catalog, sale,
 * price) hasn't loaded yet. Its silhouette deliberately mirrors SkillMarketCard
 * (a 3:4 art block + the commerce rows underneath) so the grid doesn't jump in
 * height once the real data comes in.
 *
 * Waiting is CALM (spec 2026-09-04 §2): the card's own resting surface with
 * blocks pulsing one value step above it - no border, no bright placeholders.
 */
export default function SkillCardSkeleton() {
  return (
    <li aria-hidden className="animate-pulse overflow-hidden rounded-2xl bg-card">
      <div className="aspect-square w-full bg-card-raised/40" />
      <div className="space-y-2 p-2.5 sm:p-3">
        <div className="h-7 w-24 rounded-full bg-card-raised/40" />
        <div className="flex items-baseline justify-between gap-2">
          <div className="h-3 w-10 rounded bg-card-raised/40" />
          <div className="h-3 w-12 rounded bg-card-raised/40" />
        </div>
        <div className="h-1 w-full rounded-full bg-card-raised/40" />
        <div className="flex items-center gap-2 pt-1">
          <div className="h-8 w-24 rounded-full bg-card-raised/40" />
          <div className="h-8 flex-1 rounded-full bg-card-raised/40" />
        </div>
      </div>
    </li>
  );
}
