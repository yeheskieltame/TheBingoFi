import type { Locale } from "@thebingofi/i18n/locale";

import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";
import { TREASURY_ADDRESS } from "@/lib/contracts";
import { appPath } from "@/lib/links";

export interface SocialProps {
  readonly locale: Locale;
}

/** `t.social.tiles` keys, in the order the rows render. */
const TILE_KEYS = ["daily", "quests", "plaza", "market", "profiles"] as const;

/**
 * The five live-ops surfaces that keep players coming back between matches
 * (CLAUDE.md's Social & Live-Ops section, docs/social-growth.mdx). Every row deep links
 * into the app; the profiles row showcases the platform treasury's own public
 * profile, since there is no individual player to point at from here.
 *
 * Exactly one link per row, in the order above.
 */
export function Social({ locale }: SocialProps) {
  const t = getDictionary(locale);
  const tiles = t.social.tiles;
  const hrefs: Record<(typeof TILE_KEYS)[number], string> = {
    daily: appPath("/daily"),
    quests: appPath("/quests"),
    // Wave 2: the surface renamed Plaza -> Clubhouse; link straight to the
    // new route rather than round-tripping through the web app's redirect.
    plaza: appPath("/clubhouse"),
    market: appPath("/market"),
    profiles: appPath(`/profile/${TREASURY_ADDRESS}`),
  };

  return (
    <EditorialSection id="social" label={t.nav.social} title={t.social.title}>
      <p className="max-w-2xl text-base font-light leading-[1.7] text-black/85 md:text-lg">{t.social.subtitle}</p>

      <ul className="mt-12 border-t border-black/10">
        {TILE_KEYS.map((key) => (
          <li
            key={key}
            className="grid items-center gap-4 border-b border-black/10 py-6 md:grid-cols-[220px_1fr_auto] md:gap-10"
          >
            <h3 className="text-lg font-medium">{tiles[key].title}</h3>
            <p className="max-w-md text-sm font-light text-black/75">{tiles[key].body}</p>
            <a
              href={hrefs[key]}
              aria-label={`${tiles[key].title} · ${t.social.openInApp}`}
              className="microlabel group inline-flex items-center gap-3 text-[11px] uppercase tracking-[0.25em] text-black/80 transition-colors duration-300 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            >
              {t.social.openInApp}
              <span
                aria-hidden
                className="h-px w-8 bg-black/40 transition-all duration-300 group-hover:w-12 group-hover:bg-black"
              />
            </a>
          </li>
        ))}
      </ul>
    </EditorialSection>
  );
}
