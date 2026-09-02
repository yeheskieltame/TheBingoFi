import Image, { type StaticImageData } from "next/image";
import { MODE_KEYS, modesVocabulary, type ModeKey } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import createRoom from "@thebingofi/ui/assets/cards/create-room.webp";
import openRoom from "@thebingofi/ui/assets/cards/open-room.webp";
import vsBot from "@thebingofi/ui/assets/cards/vs-bot.webp";
import vsPlayer from "@thebingofi/ui/assets/cards/vs-player.webp";

import { TiltCard } from "@/components/motion/TiltCard";
import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";

/** One card art per way into a match — CONCEPT.md §2b, spec §9.1.3. */
const CARD_ART: Record<ModeKey, StaticImageData> = { quickMatch: vsPlayer, vsBot, createRoom, roomBrowser: openRoom };

export interface ModesProps {
  readonly locale: Locale;
}

/**
 * The four ways into a match. Every card links to the app root (spec
 * §9.1.3) — picking the exact mode happens inside the app itself, this page
 * only has to get the player there.
 *
 * The whole card is that one link, so the hit target is the card and the
 * section still holds exactly four `<a>`s; the "Play now" pill inside it is a
 * `<span>` that lights on hover. `TiltCard` adds the pointer parallax on top
 * without touching the markup.
 */
export function Modes({ locale }: ModesProps) {
  const t = getDictionary(locale);
  const modes = modesVocabulary[locale];

  return (
    <Section id="modes" title={t.modes.title} subtitle={t.modes.subtitle}>
      {/* Two columns even on the narrowest phone: at one column the portrait
          card art is 480 px tall and the four modes are a 2 500 px scroll. */}
      <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
        {MODE_KEYS.map((key) => (
          <TiltCard key={key} className="h-full">
            <a
              href={APP_URL}
              className="glass group flex h-full flex-col overflow-hidden transition-transform duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost focus-visible:ring-offset-2 focus-visible:ring-offset-night"
            >
              <div className="relative aspect-[3/4] w-full">
                <Image
                  src={CARD_ART[key]}
                  alt=""
                  fill
                  sizes="(max-width: 1024px) 46vw, 25vw"
                  className="object-contain p-2"
                />
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4 pt-0">
                <h3 className="font-display text-base font-bold text-frost">{modes[key].title}</h3>
                <p className="flex-1 text-sm text-ice/80">{modes[key].desc}</p>
                <span className="mt-2 self-start rounded-full bg-glacier-deep px-4 py-2 font-display text-sm font-bold text-frost transition-colors group-hover:bg-glacier">
                  {t.modes.playCta}
                </span>
              </div>
            </a>
          </TiltCard>
        ))}
      </div>
    </Section>
  );
}
