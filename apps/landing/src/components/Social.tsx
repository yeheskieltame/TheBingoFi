import type { Locale } from "@thebingofi/i18n/locale";

import panorama from "@/assets/community-panorama.webp";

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
 * The five cards are five windows onto one wide landscape (the game app's
 * 1600×773 background): each shows the next 286 px-wide slice of the scene
 * inside its dark frame (x 80–1510), cropped to the card's 3:4 shape.
 * `size` scales the art so one slice spans the card; `positions` walks the
 * slices left to right (offset / (1600 − 286)), with the horizon kept high so
 * the white panel covers snow, not sky.
 */
const SLICE = { size: `${(1600 / 286) * 100}% auto`, y: "64%" } as const;
const SLICE_X = ["6.1%", "27.9%", "49.6%", "71.4%", "93.2%"] as const;

/**
 * The five live-ops surfaces that keep players coming back between matches
 * (CLAUDE.md's Social & Live-Ops section, docs/social-growth.mdx). Every row deep links
 * into the app; the profiles row showcases the platform treasury's own public
 * profile, since there is no individual player to point at from here.
 *
 * Rendered as five picture cards; each whole card is the one link for its
 * surface, in the order above.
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
    <EditorialSection
      id="social"
      title={t.social.title}
      centered
      className="z-20 min-h-screen !bg-transparent pt-16 md:pt-[68px]"
    >
      <p className="mx-auto -mt-4 max-w-2xl text-center text-sm font-light leading-[1.7] text-black/65 md:-mt-6 md:text-[15px]">
        {t.social.subtitle}
      </p>

      <ul className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {TILE_KEYS.map((key, index) => (
          <li key={key}>
            <a
              href={hrefs[key]}
              aria-label={`${tiles[key].title} · ${t.social.openInApp}`}
              className="group relative flex aspect-[3/4] flex-col xl:aspect-auto xl:h-[62vh] xl:min-h-[460px] justify-end overflow-hidden rounded-3xl p-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            >
              <span
                aria-hidden
                className="absolute inset-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105 motion-reduce:transition-none"
                style={{
                  backgroundImage: `url(${panorama.src})`,
                  backgroundSize: SLICE.size,
                  backgroundPosition: `${SLICE_X[index]} ${SLICE.y}`,
                }}
              />
              {/* A fade at the foot keeps the white copy legible without
                  covering the landscape the way a solid panel would. */}
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/70 via-black/30 to-transparent"
              />
              <div className="relative flex min-h-[176px] items-stretch gap-3 rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-md">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <h3 className="text-lg font-medium text-white">{tiles[key].title}</h3>
                  <p className="text-[13px] font-light leading-[1.5] text-white/80">{tiles[key].body}</p>
                  <span className="microlabel mt-auto pt-1 text-[10px] uppercase tracking-[0.2em] text-white">
                    {t.social.openInApp}
                  </span>
                </div>
                <span
                  aria-hidden
                  className="grid size-10 shrink-0 place-items-center self-end rounded-full bg-white/15 text-white transition-colors duration-300 group-hover:bg-white group-hover:text-black"
                >
                  <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.5}>
                    <path d="M4 12 12 4M5.5 4H12v6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </EditorialSection>
  );
}
