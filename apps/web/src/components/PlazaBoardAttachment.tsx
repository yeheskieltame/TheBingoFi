import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import Tilt3D from "@/components/Tilt3D";

export interface PlazaBoardAttachmentProps {
  /** 25 numbers, row-major - same layout as engine's Board. */
  readonly numbers: readonly number[];
  /** Subset of `numbers` that are marked - actual NUMBERS, not cell indices (see lib/matchShare.ts's boardAttachmentFrom). */
  readonly marked?: readonly number[];
}

/**
 * Mini 5x5 board attached to a Clubhouse (née Plaza) message (docs/social-growth.mdx's showcase
 * attachments - a board snapshot) - a tiny read-only echo of
 * MatchBoard/DraftBoard's grid, small enough to sit inline in a chat post
 * while keeping numbers legible.
 *
 * Deliberately PLAIN - no skin artwork, unlike MatchBoard/DraftBoard. A
 * board skin (lib/boardSkins.ts) is derived from the OWNER's owned skills'
 * "Featured Number" metadata, but a PlazaMessage carries no wallet/address
 * for its author (see server/API.md: PlazaMessage has no address field) -
 * there's no way to know which skills the POSTER owns from here, and the
 * READER's own owned skins have nothing to do with someone else's board.
 * Rendering plain avoids both misattributing a skin and an extra
 * per-message ownership lookup that wouldn't even resolve to the right
 * wallet.
 */
export default function PlazaBoardAttachment({ numbers, marked }: PlazaBoardAttachmentProps) {
  const locale = useLocale();
  const t = strings[locale].clubhouse;
  const markedSet = new Set(marked ?? []);

  // The shared board on a miniature of the match's 3D tray.
  return (
    <div className="mt-3 w-full max-w-[200px]">
      <p className="mb-2 font-regal text-[10px] font-bold uppercase tracking-[0.25em] text-gold">
        {t.boardAttachmentLabel}
      </p>
      <Tilt3D baseX={14} maxY={10} maxX={8} depth={6} radius="rounded-xl">
        <div className="grid grid-cols-5 gap-1 rounded-xl bg-card p-1.5 shadow-[inset_0_0_0_1px_rgb(198_160_84/0.5)]">
          {numbers.map((number, index) => {
            const isMarked = markedSet.has(number);
            return (
              <span
                key={index}
                className={`flex aspect-square items-center justify-center rounded-[5px] font-display text-[10px] font-bold sm:text-xs ${
                  isMarked
                    ? "bg-[image:var(--gradient-gilt)] text-hall-deep"
                    : "bg-[linear-gradient(180deg,#1b1f29,#0d0f14)] text-cream-muted shadow-[inset_0_0_0_1px_rgb(198_160_84/0.2)]"
                }`}
              >
                {number}
              </span>
            );
          })}
        </div>
      </Tilt3D>
    </div>
  );
}
