import BingoLetters from "@/components/BingoLetters";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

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

  return (
    <div
      // A win is marked by SURFACE, not by a border (spec 2026-09-04 §1): it
      // sits one value step up on `bg-card-raised`, a loss in the hall-deep well.
      className={`mt-2 w-full max-w-[280px] rounded-2xl p-3 ${won ? "bg-card-raised" : "bg-hall-deep"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`font-display text-sm font-bold uppercase tracking-wide ${won ? "text-gold" : "text-cream-muted"}`}
        >
          {won ? t.resultWon : t.resultLost}
        </span>
        <BingoLetters count={lines} compact />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-cream-muted">
        <span>{t.resultCalls.replace("{count}", String(calls))}</span>
        {opponent && (
          <span className="truncate">
            {t.resultOpponentPrefix}
            {opponent}
          </span>
        )}
      </div>
    </div>
  );
}
