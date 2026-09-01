import type { Locale } from "@thebingofi/i18n/locale";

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
          <div key={key} className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-night-soft/60 p-5">
            <h3 className="font-display text-base font-bold text-frost">{tiles[key].title}</h3>
            <p className="flex-1 text-sm text-ice/70">{tiles[key].body}</p>
            <a
              href={hrefs[key]}
              className="mt-2 self-start font-display text-sm font-bold text-glacier transition-colors hover:text-frost"
            >
              {t.social.openInApp}
            </a>
          </div>
        ))}
      </div>
    </Section>
  );
}
