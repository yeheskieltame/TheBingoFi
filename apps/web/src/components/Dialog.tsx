"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import Image, { type StaticImageData } from "next/image";
import { createPortal } from "react-dom";
import { LuX } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

/** Mount-state never changes after hydrate, so there is nothing that needs subscribing. */
const subscribeNoop = () => () => {};

export interface DialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly onClose: () => void;
  /** "md" (default) for option panels, "lg" for content with art/stats. */
  readonly size?: "md" | "lg";
  /**
   * Art panel (optional). When set, the modal uses a two-column layout: art
   * fills the left column, title/options/actions sit in the right column -
   * giving visual context for "what mode is this" instead of a plain dark
   * panel. On narrow screens the art drops down into a top strip so the
   * right column stays roomy.
   */
  readonly artImage?: string | StaticImageData;
  readonly children: ReactNode;
}

/**
 * Dumb: general-purpose modal. Used for game mode options (/), the daily
 * leaderboard (/daily), and skill detail (/market) - secondary content that
 * would push the page around and cover the art if rendered inline.
 *
 * Animation: overlay fade + panel spring (motion). Esc and clicking the
 * overlay close it; `overflow-hidden` on <body> is set while open so the
 * background doesn't scroll behind the modal. Portaled to <body> because
 * some pages wrap their content in a transformed element, which would
 * contain `fixed`.
 */
export default function Dialog({ open, title, description, onClose, size = "md", artImage, children }: DialogProps) {
  const locale = useLocale();
  const t = strings[locale].common;
  // The portal is only mounted after mount so server and client markup match.
  // useSyncExternalStore, not setState-in-effect: the server snapshot is
  // always false, the client snapshot is always true — no double render.
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!mounted) return null;

  const split = artImage !== undefined;
  const maxWidth = split ? "max-w-3xl" : size === "lg" ? "max-w-2xl" : "max-w-md";

  const header = (
    <div className={split ? "space-y-1" : "px-10 text-center"}>
      <h2 className="font-display text-xl font-bold text-cream">{title}</h2>
      {description && (
        <p className={`text-sm leading-relaxed text-cream-muted ${split ? "" : "mx-auto max-w-sm"}`}>{description}</p>
      )}
    </div>
  );

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button
            type="button"
            aria-label={t.close}
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-hall-deep/80 backdrop-blur-sm"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            ref={(node) => node?.focus()}
            className={`relative w-full ${maxWidth} max-h-[88vh] overflow-hidden rounded-3xl bg-card shadow-2xl shadow-black/60 outline-none`}
            initial={{ opacity: 0, scale: 0.88, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 12 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              title={t.close}
              className="absolute right-3 top-3 z-20 grid size-9 place-items-center sm:right-4 sm:top-4 sm:size-10 rounded-full bg-hall-deep/70 text-cream-muted backdrop-blur-sm transition-colors hover:bg-card-raised hover:text-cream focus-visible:bg-card-raised focus-visible:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream/60 active:scale-95"
            >
              <LuX aria-hidden className="size-5" />
            </button>

            {/* Split layout: grid-rows [auto, minmax(0,1fr)] is required - without
                a min-height-0 row, the mobile action column grows past the
                panel's max-h and its bottom gets clipped (the panel is
                `overflow-hidden`) instead of scrolling. */}
            {split ? (
              <div className="grid max-h-[88vh] grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-[minmax(0,40%)_minmax(0,1fr)] sm:grid-rows-1">
                {/* Art column: full height on desktop, a strip on mobile so
                    the action column isn't pushed off screen. */}
                <div className="relative h-28 sm:h-auto">
                  <Image
                    src={artImage}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 100vw, 320px"
                    className="object-cover object-top"
                  />
                  <div
                    aria-hidden
                    // Art lives INSIDE the card, with a hall-deep scrim so the
                    // copy beside/below it stays readable (spec 2026-09-04 §1).
                    className="absolute inset-0 bg-gradient-to-t from-hall-deep via-hall-deep/25 to-transparent sm:bg-gradient-to-r sm:from-transparent sm:via-hall-deep/10 sm:to-card"
                  />
                </div>

                <div className="min-h-0 space-y-4 overflow-y-auto p-4 pr-4 sm:space-y-5 sm:p-6 sm:pr-14">
                  {header}
                  {children}
                </div>
              </div>
            ) : (
              <div className="max-h-[88vh] space-y-4 overflow-y-auto p-4 sm:p-6">
                {header}
                {children}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
