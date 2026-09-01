import Image, { type StaticImageData } from "next/image";
import { MODE_KEYS, modesVocabulary, type ModeKey } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import createRoom from "@thebingofi/ui/assets/cards/create-room.webp";
import openRoom from "@thebingofi/ui/assets/cards/open-room.webp";
import vsBot from "@thebingofi/ui/assets/cards/vs-bot.webp";
import vsPlayer from "@thebingofi/ui/assets/cards/vs-player.webp";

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
 */
export function Modes({ locale }: ModesProps) {
  const t = getDictionary(locale);
  const modes = modesVocabulary[locale];

  return (
    <Section id="modes" title={t.modes.title} subtitle={t.modes.subtitle}>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {MODE_KEYS.map((key) => (
          <div key={key} className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-night-soft/60">
            <div className="relative aspect-[300/520] w-full">
              <Image src={CARD_ART[key]} alt="" fill sizes="(max-width: 640px) 50vw, 25vw" className="object-contain" />
            </div>
            <div className="flex flex-1 flex-col gap-2 p-4">
              <h3 className="font-display text-base font-bold text-frost">{modes[key].title}</h3>
              <p className="flex-1 text-sm text-ice/70">{modes[key].desc}</p>
              <a
                href={APP_URL}
                className="mt-2 self-start rounded-full bg-glacier-deep px-4 py-2 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier"
              >
                {t.modes.playCta}
              </a>
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}
