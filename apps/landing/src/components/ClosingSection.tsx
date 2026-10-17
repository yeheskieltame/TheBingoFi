import Image from "next/image";
import type { Locale } from "@thebingofi/i18n/locale";
import { X_URL } from "@thebingofi/ui";

import scene from "@/assets/footer.webp";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { EXPLORER_URL, WHITEPAPER_URL } from "@/lib/links";

/** The footer row's links, network and copyright: the quietest type on the page. */
const META = "microlabel text-[10px] uppercase tracking-[0.2em]";

export interface ClosingSectionProps {
  readonly locale: Locale;
}

/**
 * The page ends in the game's own world: a bright snowy morning under a faint
 * aurora, the chibi ice spirit and the polar bear at the sides and the
 * bear-cat and pink creature watching the lake. Over it, one centred column —
 * wordmark, thesis, one line of why, the way in, the non-gambling note — and a
 * single footer row.
 *
 * It is a `<footer>` because it IS the site's footer: the `contentinfo`
 * landmark that keeps the page's last screen inside a landmark. The text is
 * real HTML over the art (translatable, readable). The art is bright, so the
 * type is night-blue ink with a soft white halo, a frosted glow sits behind
 * the column, and the footer row rests on a frosted strip. The scene is masked
 * in from the page's own grey, so the page above runs straight into it.
 */
export function ClosingSection({ locale }: ClosingSectionProps) {
  const t = getDictionary(locale);
  const links = [
    { href: WHITEPAPER_URL, label: t.footer.whitepaper },
    // No GitHub link: the repository is private, so it would 404 for every visitor.
    // The explorer's ROOT, never an /address/ page: the four contract links in
    // the On-chain section are the page's only ones of those.
    { href: EXPLORER_URL, label: t.footer.explorer },
    { href: X_URL, label: t.menu.followX },
  ];

  return (
    <footer className="relative overflow-hidden bg-[#DADADA] text-[#0D1B2E]">
      <div className="relative flex min-h-screen flex-col">
        <Image
          src={scene}
          alt=""
          aria-hidden
          fill
          sizes="100vw"
          className="pointer-events-none select-none object-cover object-center [mask-image:linear-gradient(to_bottom,transparent,#000_18%)]"
        />
        {/* Frosted glass behind the text column: the scene is blurred and
            lightened there, feathered out by a radial mask so there is no
            panel edge, and the mountains and clouds stop fighting the type. */}
        <div
          aria-hidden
          className="absolute inset-0 bg-[#F1F7FD]/55 backdrop-blur-md [mask-image:radial-gradient(ellipse_36%_40%_at_50%_47%,#000_45%,transparent_100%)]"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#F1F7FD]/90 via-[#F1F7FD]/50 to-transparent"
        />

        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 pb-40 pt-28 text-center md:pb-52 md:pt-32">
          <p className="microlabel text-[11px] uppercase tracking-[0.35em] text-[#1E3450] [text-shadow:0_0_18px_rgba(255,255,255,0.9),0_0_2px_rgba(255,255,255,0.8)]">
            {t.bar.brand}
          </p>
          <h2 className="mt-6 max-w-4xl text-4xl font-medium leading-[1.1] tracking-[-0.02em] text-[#0D1B2E] [text-shadow:0_0_18px_rgba(255,255,255,0.9),0_0_2px_rgba(255,255,255,0.8)] md:text-6xl">
            {t.closing.statement.lead}
          </h2>
          <p className="mt-4 max-w-2xl text-lg font-light leading-[1.4] text-[#235581] [text-shadow:0_0_18px_rgba(255,255,255,0.9),0_0_2px_rgba(255,255,255,0.8)] md:text-2xl">
            {/* A sentence break takes a space; an em dash (the Korean copy) runs on. */}
            {t.closing.statement.middle}
            {t.closing.statement.middle.endsWith("—") ? "" : " "}
            {t.closing.statement.close}
          </p>
          <p className="mt-6 max-w-xl text-sm font-light leading-[1.8] text-[#16283F] [text-shadow:0_0_18px_rgba(255,255,255,0.9),0_0_2px_rgba(255,255,255,0.8)]">
            {t.closing.subtext}
          </p>

          {/* The bar owns the page's one `data-testid="launch-app"`; this is
              the same destination said a second time, at the end. */}
          <a
            href={APP_URL}
            className="group mt-10 inline-flex items-center gap-3 rounded-full bg-[#2F6FAE] px-7 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-white shadow-[0_5px_0_#1D4D7D] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#3A7CB8] hover:shadow-[0_7px_0_#1D4D7D] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0D1B2E] active:translate-y-0.5 active:shadow-[0_2px_0_#1D4D7D] motion-reduce:transition-none"
          >
            {t.closing.cta}
            <svg
              viewBox="0 0 16 16"
              className="size-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              aria-hidden
            >
              <path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>

          <p className="mt-8 max-w-md text-xs font-light leading-[1.8] text-[#1E3450] [text-shadow:0_0_18px_rgba(255,255,255,0.9),0_0_2px_rgba(255,255,255,0.8)]">
            {t.footer.disclaimer}
          </p>
        </div>

        <div className="relative z-10 border-t border-[#0D1B2E]/10 bg-white/55 px-6 py-5 backdrop-blur-md md:px-12 lg:px-16">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
              {links.map((link, index) => (
                <span key={link.href} className="flex items-center gap-x-3">
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${META} text-[#16283F]/75 transition-colors duration-300 hover:text-[#0D1B2E] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0D1B2E]`}
                  >
                    {link.label}
                  </a>
                  {index < links.length - 1 && (
                    <span aria-hidden className={`${META} text-[#16283F]/35`}>
                      ·
                    </span>
                  )}
                </span>
              ))}
            </div>
            <p className={`${META} text-[#16283F]/65`}>{t.closing.network}</p>
            <p className={`${META} text-[#16283F]/65`}>{t.closing.copyright}</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
