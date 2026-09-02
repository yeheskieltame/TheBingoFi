"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export interface NavbarProps {
  readonly labels: {
    brand: string;
    season: string;
    year: string;
    line1: string;
    line2: string;
    launch: string;
    menuOpen: string;
    menuClose: string;
    networkLabel: string;
    networkValue: string;
    playLabel: string;
    playValue: string;
    copyright: string;
    /** Accessible name for the bar's landmark. */
    nav: string;
  };
  /** The five in-page section anchors, in nav order. */
  readonly links: readonly { href: string; label: string }[];
  readonly locales: readonly { code: "en" | "ko"; href: string; label: string; current: boolean }[];
  /** Launch App target. This anchor is the page's only `data-testid="launch-app"`. */
  readonly appUrl: string;
}

/** The reference's one easing curve, used by the curtain, the links and the hamburger. */
const EASE = "ease-[cubic-bezier(0.76,0,0.24,1)]";

/** Every string in the bar is set the same way (reference §4a). */
const BAR_TEXT = "microlabel text-[10px] md:text-xs tracking-[0.15em] uppercase text-white leading-tight";

/** A focus ring that survives `mix-blend-difference` and the black curtain alike. */
const FOCUS_RING = "focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4";

/** Milliseconds between two menu links entering; the fifth lands at 400 ms. */
const LINK_STAGGER_MS = 80;

/** The bottom row follows the last link (reference §4b). */
const BOTTOM_ROW_DELAY_MS = 450;

const MENU_ID = "site-menu";

/**
 * The page's chrome: a fixed `mix-blend-difference` bar whose white text
 * inverts over whatever scrolls beneath it, and the fullscreen menu it opens
 * as a clip-path curtain.
 *
 * The curtain is a SIBLING of the bar, not a child: `mix-blend-difference`
 * would invert the black scrim with it and the menu would come up white.
 * The bar stays above the curtain (z-60 over z-55) so the hamburger can be
 * closed again from the same place it was opened.
 *
 * This is the page's only interactive state. Everything it prints arrives as
 * props from `SiteBar`, so no dictionary reaches the client bundle.
 */
export function Navbar({ labels, links, locales, appUrl }: NavbarProps) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const curtainRef = useRef<HTMLDivElement>(null);

  // The scroll lock, Escape, focus-on-open and the Tab trap all live together:
  // all four only apply while the curtain is down.
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusables = () =>
      Array.from(
        curtainRef.current?.querySelectorAll<HTMLElement>('a[href], button, [tabindex]:not([tabindex="-1"])') ?? [],
      );
    focusables()[0]?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        // Focus was inside the curtain; hand it back to the control that opened it.
        toggleRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      // Keep Tab/Shift+Tab cycling within the curtain's own links instead of
      // escaping into the scroll-locked, invisible content behind the scrim.
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <header>
      {/* `mix-blend-difference` inverts correctly over a flat backdrop (the
          fixed night sky, the curtain's own scrim) but proved unreliable
          over the hero media itself: Phase 7b revisions 2–3 found it
          silently stopped differencing wherever the hero film sat behind a
          `mask-image` — a browser blend-group quirk, not spec-mandated
          behaviour — and the bar washed out to a near-flat mid-tone over the
          film's bright highlights. Revision 4 removed that mask (the studio
          floor is keyed per-pixel instead — `lib/hero.ts`'s
          `HERO_MEDIA_BLEND`), but the hero media still is not a flat
          backdrop: the frame bank's canvas now carries real per-pixel alpha
          and the `<video>` fallback carries its own `mix-blend-mode:
          multiply`, either of which could reintroduce the same failure mode
          in some browser. `drop-shadow` sidesteps the question entirely —
          unlike the blend, it reads the bar's already-rendered alpha (a
          glyph is opaque whether or not the blend under it is behaving), so
          it always paints a true dark ring, tight to each letterform, with
          nothing washed. That ring is not a scrim: it never touches a pixel
          the text does not occupy, so the figure itself stays exactly as
          bright as the film renders it. */}
      <nav
        aria-label={labels.nav}
        className={`pointer-events-none fixed left-0 right-0 top-0 z-[60] flex items-start justify-between px-5 pb-4 pt-4 mix-blend-difference md:px-10 md:pt-5 ${BAR_TEXT}`}
        style={{ filter: "drop-shadow(0 0 2px rgba(0,0,0,0.9)) drop-shadow(0 0 6px rgba(0,0,0,0.6))" }}
      >
        <p className="pointer-events-auto">
          <span className="font-medium">{labels.brand}</span> <span className="opacity-50">©</span>
        </p>

        <div className="hidden text-center sm:block">
          <span className="block">{labels.season}</span>
          <span className="block opacity-50">{labels.year}</span>
        </div>

        <div className="hidden text-center md:block">
          <span className="block">{labels.line1}</span>
          <span className="block opacity-50">{labels.line2}</span>
        </div>

        <div className="pointer-events-auto flex items-start gap-5">
          {locales.map((locale) => (
            <Link
              key={locale.code}
              href={locale.href}
              // Prefetching the other locale's page buys nothing (one small
              // page) and its response used to flip the NEXT_LOCALE cookie.
              prefetch={false}
              hrefLang={locale.code}
              lang={locale.code}
              // The visible "KO" has to be part of the accessible name, or a
              // voice-control user saying "click KO" hits nothing (WCAG 2.5.3).
              // The language's own name follows it, so a screen reader still
              // announces which language the link leads to.
              aria-label={`${locale.code.toUpperCase()} · ${locale.label}`}
              aria-current={locale.current ? "page" : undefined}
              className={`transition-opacity hover:opacity-100 ${FOCUS_RING} ${locale.current ? "" : "opacity-50"}`}
            >
              {locale.code.toUpperCase()}
            </Link>
          ))}

          <a
            href={appUrl}
            data-testid="launch-app"
            className={`whitespace-nowrap underline decoration-white/40 underline-offset-4 transition-colors hover:decoration-white ${FOCUS_RING}`}
          >
            {labels.launch}
          </a>

          <button
            ref={toggleRef}
            type="button"
            onClick={() => setOpen((current) => !current)}
            aria-label={open ? labels.menuClose : labels.menuOpen}
            aria-expanded={open}
            aria-controls={MENU_ID}
            className={`relative flex h-5 w-7 flex-col items-end justify-between ${FOCUS_RING}`}
          >
            <span
              className={`block h-[1.5px] w-full origin-center bg-white transition-all duration-500 ${EASE}`}
              style={{ transform: open ? "translateY(7.5px) rotate(45deg)" : undefined }}
            />
            <span
              className={`block h-[1.5px] bg-white transition-all duration-500 ${EASE}`}
              style={{ width: open ? "100%" : "60%", opacity: open ? 0 : 1, transform: open ? "scaleX(0)" : undefined }}
            />
            <span
              className={`block h-[1.5px] origin-center bg-white transition-all duration-500 ${EASE}`}
              style={{
                width: open ? "100%" : "80%",
                transform: open ? "translateY(-7.5px) rotate(-45deg)" : undefined,
              }}
            />
          </button>
        </div>
      </nav>

      {/* The curtain. `clip-path` rather than a transform so the content behind
          it never moves and the reveal reads as a sheet being drawn down. */}
      <div
        ref={curtainRef}
        id={MENU_ID}
        aria-hidden={!open}
        className={`fixed inset-0 z-[55] transition-all duration-700 ${EASE}`}
        style={{
          clipPath: open ? "inset(0% 0% 0% 0%)" : "inset(0% 0% 100% 0%)",
          pointerEvents: open ? "auto" : "none",
        }}
      >
        <div className="absolute inset-0 bg-black/[0.97] backdrop-blur-md" />

        <div className="relative z-10 flex h-full flex-col justify-between px-6 pb-10 pt-24 md:px-12 lg:px-16">
          {/* `overflow-hidden` on the anchor is what masks the slide-up: the
              span starts a full line-height below its own box. */}
          <div className="flex flex-col gap-1">
            {links.map((link, index) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                tabIndex={open ? 0 : -1}
                className={`group block overflow-hidden py-2 ${FOCUS_RING}`}
              >
                <span
                  className={`block text-[11vw] font-black uppercase leading-[1.1] tracking-[-0.03em] text-white/90 transition-all duration-700 sm:text-[8vw] md:text-[6vw] ${EASE} group-hover:translate-x-3 group-hover:text-white`}
                  style={{
                    transform: open ? "translateY(0)" : "translateY(110%)",
                    // Delays stagger the entrance only; closing is one gesture.
                    transitionDelay: open ? `${(index + 1) * LINK_STAGGER_MS}ms` : "0ms",
                  }}
                >
                  {link.label}
                </span>
              </a>
            ))}
          </div>

          <div
            className={`flex flex-col items-start justify-between gap-6 transition-all duration-500 sm:flex-row sm:items-end ${EASE}`}
            style={{
              opacity: open ? 1 : 0,
              transform: open ? "translateY(0)" : "translateY(20px)",
              transitionDelay: open ? `${BOTTOM_ROW_DELAY_MS}ms` : "0ms",
            }}
          >
            <div>
              <p className="microlabel mb-1.5 text-[10px] uppercase tracking-[0.25em] text-white/30">
                {labels.networkLabel}
              </p>
              <p className="text-xs font-light leading-relaxed text-white/50">{labels.networkValue}</p>
            </div>
            <div>
              <p className="microlabel mb-1.5 text-[10px] uppercase tracking-[0.25em] text-white/30">
                {labels.playLabel}
              </p>
              <p className="text-xs font-light leading-relaxed text-white/50">{labels.playValue}</p>
            </div>
            <p className="microlabel hidden text-[10px] uppercase tracking-[0.2em] text-white/20 sm:block">
              {labels.copyright}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}
