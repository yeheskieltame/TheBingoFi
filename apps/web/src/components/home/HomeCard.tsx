"use client";

import Image from "next/image";
import Link from "next/link";
import type { IconType } from "react-icons";
import { LuChevronRight } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import GiltFrame from "@/components/ornament/GiltFrame";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import type { UiError } from "@/i18n/errors";

/**
 * The frame every Home dashboard card shares: a lobby card (globals.css
 * `.game-card`, navy glass over the world) whose header - an icon and a
 * game-face title - links to the full surface (/daily, /quests, /market).
 * Optional `art` paints an illustration behind the content.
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
  /** Gold glyph before the title. */
  readonly icon?: IconType;
  /** Illustration behind the content, with a scrim that keeps the copy readable. */
  readonly art?: { readonly src: string; readonly position?: string };
  /** Entrance stagger in ms (globals.css `.rise-in`). */
  readonly delay?: number;
  readonly children: React.ReactNode;
}

export default function HomeCard({
  href,
  label,
  className = "",
  corners = true,
  icon: Icon,
  art,
  delay = 0,
  children,
}: HomeCardProps) {
  return (
    <section
      className={`game-card rise-in relative overflow-hidden ${className}`}
      style={{ "--rise-delay": `${delay}ms` } as React.CSSProperties}
    >
      {art && (
        <>
          <Image
            src={art.src}
            alt=""
            fill
            sizes="(max-width: 1024px) 100vw, 720px"
            className={`ken-burns object-cover ${art.position ?? "object-center"}`}
          />
          <span
            aria-hidden
            className="absolute inset-0 bg-gradient-to-r from-[#0c1030]/95 via-[#0c1030]/70 to-[#0c1030]/10"
          />
        </>
      )}
      <GiltFrame corners={corners} className="rounded-3xl" />
      <Link
        href={href}
        className="relative flex items-center gap-2.5 px-5 pb-2 pt-4 text-[#ffd66b]/70 transition-colors hover:text-[#ffd66b]"
      >
        {Icon && (
          <Icon aria-hidden className="size-5 shrink-0 text-[#ffd66b] drop-shadow-[0_0_8px_rgb(255_190_80/0.6)]" />
        )}
        <h2 className="heading-game flex-1 text-lg">{label}</h2>
        <LuChevronRight aria-hidden className="size-5 shrink-0" />
      </Link>
      <div className="relative px-5 pb-5">{children}</div>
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
