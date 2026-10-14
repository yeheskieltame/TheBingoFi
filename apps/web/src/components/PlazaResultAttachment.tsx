import BingoLetters from "@/components/BingoLetters";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { countText } from "@/lib/plural";

export interface PlazaResultAttachmentProps {
  readonly won: boolean;
  /** Completed line count, 0-5 - rendered as B-I-N-G-O letters via BingoLetters (compact). */
  readonly lines: number;
  readonly calls: number;
  readonly opponent?: string;
}

/**
 * Match-result card attached to a Clubhouse (née Plaza) message (docs/social-growth.mdx) - built
 * from real /play/match data (see components/MatchResult.tsx's "Share to
 * Clubhouse" button, app/play/match/page.tsx's handleShareToPlaza), never invented
 * numbers. Win/loss status is the biggest, most contrasted element (same
 * "a moment, not just a notification" intent as MatchResult itself); line
 * progress reuses the same B-I-N-G-O letters players already read in-match
 * rather than a bare number, so the card stays legible even out of context.
 */
export default function PlazaResultAttachment({ won, lines, calls, opponent }: PlazaResultAttachmentProps) {
  const locale = useLocale();
  const t = strings[locale].clubhouse;

  // A match ticket: a gold stripe down the edge for a win, a muted one for a loss.
  return (
    <div className="mt-3 flex w-full max-w-[320px] overflow-hidden rounded-xl bg-hall-deep ring-1 ring-gold/30">
      <span aria-hidden className={`w-1.5 shrink-0 ${won ? "bg-[image:var(--gradient-gilt)]" : "bg-cream-muted/25"}`} />
      <div className="min-w-0 flex-1 p-3">
        <div className="flex items-center justify-between gap-3">
          <span
            className={`font-regal text-lg font-black uppercase tracking-[0.12em] ${won ? "text-gilt" : "text-cream-muted"}`}
          >
            {won ? t.resultWon : t.resultLost}
          </span>
          <BingoLetters count={lines} compact />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-cream-muted">
          <span>{countText(t.resultCalls, calls)}</span>
          {opponent && (
            <span className="truncate">
              {t.resultOpponentPrefix}
              {opponent}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
