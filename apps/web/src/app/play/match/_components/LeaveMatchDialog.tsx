"use client";

import Dialog from "@/components/Dialog";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

/** An in-app confirm (never window.confirm): leaving a live match forfeits it. */
export default function LeaveMatchDialog({
  open,
  forfeits,
  onStay,
  onLeave,
}: {
  readonly open: boolean;
  /** A live match (forfeit wording) rather than the draft. */
  readonly forfeits: boolean;
  readonly onStay: () => void;
  readonly onLeave: () => void;
}) {
  const locale = useLocale();
  const t = strings[locale].play;

  return (
    <Dialog
      open={open}
      title={t.leaveConfirm.title}
      description={forfeits ? t.leaveConfirm.forfeit : t.leaveConfirm.draft}
      onClose={onStay}
    >
      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={onStay}
          className="rounded-full bg-card-raised px-6 py-2.5 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep"
        >
          {t.leaveConfirm.stay}
        </button>
        <button
          type="button"
          onClick={onLeave}
          className="rounded-full border border-red-400/50 bg-red-950/60 px-6 py-2.5 font-display text-sm font-bold text-red-200 transition-colors hover:bg-red-900/70"
        >
          {t.leaveConfirm.leave}
        </button>
      </div>
    </Dialog>
  );
}
