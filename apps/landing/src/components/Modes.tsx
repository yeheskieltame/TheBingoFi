import Image, { type StaticImageData } from "next/image";
import { MODE_KEYS, modesVocabulary, type ModeKey } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import createRoom from "@thebingofi/ui/assets/cards/create-room.webp";
import openRoom from "@thebingofi/ui/assets/cards/open-room.webp";
import vsBot from "@thebingofi/ui/assets/cards/vs-bot.webp";
import vsPlayer from "@thebingofi/ui/assets/cards/vs-player.webp";

import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";

/** One card art per way into a match — CONCEPT.md §2b, spec §9.1.3. */
const CARD_ART: Record<ModeKey, StaticImageData> = { quickMatch: vsPlayer, vsBot, createRoom, roomBrowser: openRoom };

/** Rendered width of the card art; the height follows each file's own aspect. */
const ART_WIDTH = 96;

export interface ModesProps {
  readonly locale: Locale;
}

/**
 * The four ways into a match, as an editorial table: one hairline-separated
 * row each, the card art in grayscale until it is pointed at, and exactly one
 * link per row to the app root (spec §9.1.3) — picking the exact mode happens
 * inside the app, this page only has to get the player there.
 */
export function Modes({ locale }: ModesProps) {
  const t = getDictionary(locale);
  const modes = modesVocabulary[locale];

  return (
    <EditorialSection id="modes" label={t.nav.modes} title={t.modes.title}>
      <p className="max-w-2xl text-base font-light leading-[1.7] text-white/85 md:text-lg">{t.modes.subtitle}</p>

      <ul className="mt-12 border-t border-white/10">
        {MODE_KEYS.map((key) => {
          const art = CARD_ART[key];
          return (
            <li
              key={key}
              className="grid items-center gap-6 border-b border-white/10 py-6 md:grid-cols-[96px_1fr_auto] md:gap-10"
            >
              {/* The night ground reads the card art's own colour better than
                  it read against OBSIDIAN's light one, so the resting state
                  is toned down rather than fully desaturated — full grayscale
                  on a dark ground looked flat and lifeless in review. */}
              <Image
                src={art}
                alt=""
                width={ART_WIDTH}
                height={Math.round((ART_WIDTH * art.height) / art.width)}
                className="opacity-70 grayscale-[0.4] transition duration-500 hover:opacity-100 hover:grayscale-0"
              />
              <div className="flex flex-col gap-2">
                <h3 className="text-xl font-medium">{modes[key].title}</h3>
                <p className="max-w-md text-sm font-light text-white/75">{modes[key].desc}</p>
              </div>
              <a
                href={APP_URL}
                aria-label={`${modes[key].title} · ${t.modes.playCta}`}
                className="microlabel group inline-flex items-center gap-3 text-[11px] uppercase tracking-[0.25em] text-white/80 transition-colors duration-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                {t.modes.playCta}
                <span
                  aria-hidden
                  className="h-px w-8 bg-white/40 transition-all duration-300 group-hover:w-12 group-hover:bg-white"
                />
              </a>
            </li>
          );
        })}
      </ul>
    </EditorialSection>
  );
}
