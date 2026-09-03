"use client";

import Link from "next/link";
import { LuChevronRight } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import type { UiError } from "@/i18n/errors";

/**
 * The frame every Home dashboard card shares: a frost-bordered night panel
 * whose whole header is the link to the full surface (/daily, /quests,
 * /market), titled by a 10px tracked uppercase micro-label - the same card
 * language the /play hub uses, so Home and Play read as one product.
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
  readonly children: React.ReactNode;
}

export default function HomeCard({ href, label, className = "", children }: HomeCardProps) {
  return (
    <section
      className={`overflow-hidden rounded-3xl border border-white/10 bg-night-soft/70 backdrop-blur-md ${className}`}
    >
      <Link
        href={href}
        className="flex items-center justify-between gap-2 px-4 pb-2 pt-4 text-ice/45 transition-colors hover:text-frost"
      >
        <h2 className="font-display text-[10px] font-bold uppercase tracking-[0.2em]">{label}</h2>
        <LuChevronRight aria-hidden className="size-4 shrink-0" />
      </Link>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

/**
 * A card's compact failure line. Localized from the server's stable `code`
 * where there is one (i18n/errors.ts), falling back to `home.cardError`
 * rather than an English diagnostic - a dashboard card is too small a
 * surface for a developer sentence.
 */
export function CardError({ error }: { readonly error: UiError }) {
  const locale = useLocale();
  const t = strings[locale];
  const message = error.code ? errorMessage(t, error.code, t.home.cardError) : t.home.cardError;

  return (
    <p role="alert" className="rounded-xl border border-red-500/30 bg-red-950/40 px-3 py-2 text-xs text-red-200">
      {message}
    </p>
  );
}

/**
 * The placeholder shown while a card's fetch is in flight - a shape, never a
 * guessed number (CLAUDE.md: the server is authoritative).
 */
export function CardSkeleton({ rows = 2 }: { readonly rows?: number }) {
  return (
    <div aria-hidden className="space-y-2">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-6 animate-pulse rounded-lg bg-white/5" />
      ))}
    </div>
  );
}
