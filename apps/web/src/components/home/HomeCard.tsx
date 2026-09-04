"use client";

import Link from "next/link";
import { LuChevronRight } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import GiltFrame from "@/components/ornament/GiltFrame";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import type { UiError } from "@/i18n/errors";

/**
 * The frame every Home dashboard card shares: a SOLID card surface whose whole
 * header is the link to the full surface (/daily, /quests, /market), titled by
 * a 10px tracked uppercase micro-label - the same card language the /play hub
 * uses, so Home and Play read as one product.
 *
 * Surface language (spec 2026-09-04 §1): `bg-card` is one value step lighter
 * than the hall canvas, so the card lifts off the page WITHOUT a hairline
 * border; the soft shadow does the rest.
 *
 * Cards are dumb: app/page.tsx owns the hooks and hands each card its OWN
 * data and its OWN error, which is what keeps them isolated - a card renders
 * `CardError` only while its own data is missing (lib/homeDashboard.ts's
 * `homeCardState`), so one failed fetch never blanks a sibling.
 */
export interface HomeCardProps {
  /** Where the card's header links - the full surface this card is a peek at. */
  readonly href: string;
  readonly label: string;
  /** Grid placement from the page (e.g. "lg:col-span-5"); the card never picks its own column. */
  readonly className?: string;
  /**
   * Corner filigrees on the card's `GiltFrame`. `false` is the spec's
   * pressure valve (2026-09-04 §2): a list-dense card - the quest snapshot,
   * the leaderboard peek - keeps the gilt hairline and drops the four
   * corners, so rows of text never read as caged.
   */
  readonly corners?: boolean;
  readonly children: React.ReactNode;
}

export default function HomeCard({ href, label, className = "", corners = true, children }: HomeCardProps) {
  return (
    // GILT (spec 2026-09-04 §4): `GiltFrame` is a pure overlay, so `relative`
    // is the only thing that changes about this card's own box.
    <section
      className={`relative overflow-hidden rounded-3xl bg-card shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] ${className}`}
    >
      <GiltFrame corners={corners} className="rounded-3xl" />
      <Link
        href={href}
        className="flex items-center justify-between gap-2 px-4 pb-2 pt-4 text-cream-muted transition-colors hover:text-cream"
      >
        {/* Gold micro-label: a card's title is a section heading, which is
            exactly the "frame and glory" half of the gold rule (`gold` on
            `card` is 6.6:1), and the same treatment the shell's right-rail
            modules already took. The label now holds its colour on hover -
            the chevron beside it is what still lights up. */}
        <h2 className="font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{label}</h2>
        <LuChevronRight aria-hidden className="size-4 shrink-0" />
      </Link>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

/**
 * A card's compact failure line, and THE error treatment for every module
 * outside the live match (spec 2026-09-04 §2): a calm muted note in a
 * `bg-hall-deep` well on the card's own surface - never a red-bordered box.
 * Ice-blue (`arctic`) is reserved for actions and for genuinely destructive
 * or blocking moments; a module that could not load is neither.
 *
 * Localized from the server's stable `code` where there is one
 * (i18n/errors.ts), falling back to `home.cardError` rather than an English
 * diagnostic - a dashboard card is too small a surface for a developer
 * sentence. `role="alert"` stays: the state is quiet to LOOK at, not hidden.
 */
export function CardError({ error }: { readonly error: UiError }) {
  const locale = useLocale();
  const t = strings[locale];
  const message = error.code ? errorMessage(t, error.code, t.home.cardError) : t.home.cardError;

  return (
    <p role="alert" className="rounded-xl bg-hall-deep px-3 py-2 text-xs leading-relaxed text-cream-muted">
      {message}
    </p>
  );
}

/**
 * The placeholder shown while a card's fetch is in flight - a shape, never a
 * guessed number (CLAUDE.md: the server is authoritative). It pulses one value
 * step above the card it sits on, so waiting reads as calm rather than as a
 * bright hole in the layout.
 */
export function CardSkeleton({ rows = 2 }: { readonly rows?: number }) {
  return (
    <div aria-hidden className="space-y-2">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-6 animate-pulse rounded-lg bg-card-raised/40" />
      ))}
    </div>
  );
}
