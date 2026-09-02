import type { Locale } from "@thebingofi/i18n/locale";

import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { EXPLORER_URL, GITHUB_URL, WHITEPAPER_URL } from "@/lib/links";

/** The closing's micro-labels: the quietest type on the page (reference §6). */
const LABEL = "microlabel text-[10px] uppercase tracking-[0.3em] text-white/50";
/** The off-site links and the copyright, quieter still. */
const META = "microlabel text-[10px] uppercase tracking-[0.2em]";

export interface ClosingSectionProps {
  readonly locale: Locale;
}

/**
 * The page ends in black (reference §6): the project's thesis set large and
 * light, the non-gambling disclaimer under it, and the site's own footer row —
 * network, the way in, the off-site links, the copyright.
 *
 * It is a `<footer>` rather than the reference's `<section>` because it IS the
 * site's footer now: `SiteFooter` is gone, and a `contentinfo` landmark is the
 * only thing that keeps the page's last screen inside a landmark at all. Every
 * class is the reference's.
 *
 * The statement's three parts are separate strings because the middle one is a
 * tone quieter than the two around it. The `<br>`s only exist from `sm` up; on
 * a phone the parts flow together as the one sentence they are.
 */
export function ClosingSection({ locale }: ClosingSectionProps) {
  const t = getDictionary(locale);
  const links = [
    { href: WHITEPAPER_URL, label: t.footer.whitepaper },
    { href: GITHUB_URL, label: t.footer.github },
    // The explorer's ROOT, never an /address/ page: the four contract links in
    // the On-chain section are the page's only ones of those.
    { href: EXPLORER_URL, label: t.footer.explorer },
  ];

  return (
    <footer className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-black">
      <div className="w-full px-6 pt-16 md:px-12 md:pt-20 lg:px-16">
        <div className="h-px w-full bg-white/10" />
      </div>

      <div className="flex flex-1 flex-col justify-center px-6 py-16 md:px-12 lg:px-16">
        <p className={`${LABEL} mb-8`}>{t.closing.label}</p>
        <h2 className="max-w-5xl text-[8vw] font-light leading-[1.15] tracking-[-0.02em] text-white/90 sm:text-[7vw] md:text-[5vw] lg:text-[4vw]">
          {t.closing.statement.lead}
          <br className="hidden sm:block" /> <span className="text-white/40">{t.closing.statement.middle}</span>
          <br className="hidden sm:block" /> <span>{t.closing.statement.close}</span>
        </h2>
        <p className="mt-10 max-w-md text-xs font-light leading-[1.8] text-white/60 md:text-sm">{t.closing.subtext}</p>
        <p className="mt-4 max-w-md text-xs font-light leading-[1.8] text-white/60">{t.footer.disclaimer}</p>
      </div>

      <div className="px-6 pb-10 md:px-12 lg:px-16">
        <div className="mb-8 h-px w-full bg-white/10" />

        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className={`${LABEL} mb-2`}>{t.closing.networkLabel}</p>
            <p className="text-sm font-light leading-relaxed text-white/60">
              {t.closing.networkValue.map((line, index) => (
                <span key={line}>
                  {line}
                  {index < t.closing.networkValue.length - 1 && <br />}
                </span>
              ))}
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 md:items-end">
            <p className={LABEL}>{t.closing.ctaLabel}</p>
            {/* The bar owns the page's one `data-testid="launch-app"`; this is
                the same destination said a second time, at the end. */}
            <a
              href={APP_URL}
              className="group inline-flex items-center gap-3 text-white/80 transition-colors duration-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              <span className="text-sm font-light tracking-wide">{t.closing.cta}</span>
              <span
                aria-hidden
                className="h-px w-8 bg-white/40 transition-all duration-300 group-hover:w-12 group-hover:bg-white"
              />
            </a>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {links.map((link, index) => (
              <span key={link.href} className="flex items-center gap-x-3">
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${META} text-white/50 transition-colors duration-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white`}
                >
                  {link.label}
                </a>
                {index < links.length - 1 && (
                  <span aria-hidden className={`${META} text-white/30`}>
                    ·
                  </span>
                )}
              </span>
            ))}
          </div>
          <p className={`${META} text-white/50`}>{t.closing.copyright}</p>
        </div>
      </div>
    </footer>
  );
}
