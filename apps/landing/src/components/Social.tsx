import type { Locale } from "@thebingofi/i18n/locale";

import { TiltCard } from "@/components/motion/TiltCard";
import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";
import { TREASURY_ADDRESS } from "@/lib/contracts";
import { appPath } from "@/lib/links";

export interface SocialProps {
  readonly locale: Locale;
}

/** `t.social.tiles` keys, in the order the grid renders. */
const TILE_KEYS = ["daily", "quests", "plaza", "market", "profiles"] as const;

/**
 * The five live-ops surfaces that keep players coming back between matches
 * (CLAUDE.md's Social & Live-Ops section, CONCEPT.md §7). Every tile deep
 * links into the app; the profiles tile showcases the platform treasury's
 * own public profile since there is no individual player to point at here.
 *
 * As in `Modes`, the whole tile is the link — five `<a>`s in the section, in
 * the order above.
 */
export function Social({ locale }: SocialProps) {
  const t = getDictionary(locale);
  const tiles = t.social.tiles;
  const hrefs: Record<(typeof TILE_KEYS)[number], string> = {
    daily: appPath("/daily"),
    quests: appPath("/quests"),
    plaza: appPath("/plaza"),
    market: appPath("/market"),
    profiles: appPath(`/profile/${TREASURY_ADDRESS}`),
  };

  return (
    <Section id="social" title={t.social.title} subtitle={t.social.subtitle}>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {TILE_KEYS.map((key) => (
          <TiltCard key={key} className="h-full">
            <a
              href={hrefs[key]}
              className="glass group flex h-full flex-col gap-2 p-5 transition-transform duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost focus-visible:ring-offset-2 focus-visible:ring-offset-night"
            >
              <h3 className="font-display text-base font-bold text-frost">{tiles[key].title}</h3>
              <p className="flex-1 text-sm text-ice/80">{tiles[key].body}</p>
              <span className="mt-3 inline-flex items-center gap-1.5 font-display text-sm font-bold text-ice transition-colors group-hover:text-frost">
                {t.social.openInApp}
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-3.5 transition-transform group-hover:translate-x-0.5"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </a>
          </TiltCard>
        ))}
      </div>
    </Section>
  );
}
