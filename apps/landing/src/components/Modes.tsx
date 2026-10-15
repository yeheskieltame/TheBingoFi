import Image, { type StaticImageData } from "next/image";
import { MODE_KEYS, modesVocabulary, type ModeKey } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";

import fogFront from "@/assets/fog-2.webp";
import vaporBack from "@/assets/fog-1.webp";
import bot from "@/assets/mode-cards/bot.webp";
import friends from "@/assets/mode-cards/friends.webp";
import quick from "@/assets/mode-cards/quick.webp";
import arena from "@/assets/mode-cards/ranked.webp";
import stage from "@/assets/modes-stage.webp";
import { EditorialSection } from "@/components/EditorialSection";
import { CircularCarousel } from "@/components/motion/CircularCarousel";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";

/**
 * One card art per way into a match — docs/gameplay.mdx, spec §9.1.3. The app's
 * Play cards (@thebingofi/ui/assets/cards) with a gilt frame baked in: the
 * carousel slices each card into strips, so a CSS frame cannot follow the curve.
 */
const CARD_ART: Record<ModeKey, StaticImageData> = {
  quickMatch: quick,
  vsBot: bot,
  createRoom: friends,
  roomBrowser: arena,
};

/**
 * The arena art and its two air layers share one 1536×1024 canvas, so all
 * three sit in the same box and line up exactly. The carousel keeps its cards
 * at a fixed size (cardWidth 180) and centres the ring vertically, so the
 * front card's feet sit at `50% − 178px` above the box bottom at any box
 * height (measured). The art, scaled to the cards (797px wide), is anchored
 * 46px below the feet so they stand on the rim; the air 24px below. On a
 * phone the ring is width-bound and sits higher, so both lift 100px there.
 */
const ARENA_BOX =
  "pointer-events-none absolute inset-x-0 bottom-[calc(50%-124px)] md:bottom-[calc(50%-224px)] mx-auto h-auto w-full max-w-[797px] select-none";
const ARENA_SIZES = "(min-width: 797px) 797px, 100vw";
/**
 * The air layers sit a little higher than the arena so their densest band
 * crosses the cards' feet — white mist only reads against something darker
 * than itself, and the snow and the #DADADA page are not. Only the left and
 * right canvas edges are feathered; the fog's bottom edge lands on snow, where
 * white on white hides it.
 */
const AIR_BOX =
  "pointer-events-none absolute inset-x-0 bottom-[calc(50%-102px)] md:bottom-[calc(50%-202px)] mx-auto h-auto w-full max-w-[797px] select-none";
const AIR_MASK = "[mask-image:linear-gradient(to_right,transparent,#000_14%,#000_86%,transparent)]";

/** Card art aspect (720 × 1290, the framed files in assets/mode-cards). */
const ART_ASPECT = 640 / 1147;

export interface ModesProps {
  readonly locale: Locale;
}

/**
 * The four ways into a match, as their card art turning on a 3D ring (the
 * `CircularCarousel` island): the front card's title and description ride as
 * the caption, and one link under the ring goes to the app root (spec §9.1.3) —
 * picking the exact mode happens inside the app, this page only has to get the
 * player there.
 *
 * The caption is decorative (`aria-hidden` inside the carousel), so the same
 * four title/description pairs are also written out as a visually hidden list.
 */
export function Modes({ locale }: ModesProps) {
  const t = getDictionary(locale);
  const modes = modesVocabulary[locale];
  const items = MODE_KEYS.map((key) => ({
    src: CARD_ART[key].src,
    alt: modes[key].title,
    title: modes[key].title,
    subtitle: modes[key].desc,
  }));

  return (
    <EditorialSection id="modes" title={t.modes.title} centered className="min-h-[100svh] pb-6 pt-24 md:pt-28">
      <p className="mx-auto -mt-4 max-w-2xl text-center text-sm font-light leading-[1.7] text-black/65 md:-mt-6 md:text-[15px]">
        {t.modes.subtitle}
      </p>

      <ul className="sr-only">
        {MODE_KEYS.map((key) => (
          <li key={key}>
            {modes[key].title}: {modes[key].desc}
          </li>
        ))}
      </ul>

      {/* Height follows the viewport, so heading, arena and "Play now" fit one screen. */}
      <div className="relative mx-auto -mt-12 h-[max(480px,calc(100svh-311px))] max-h-[820px] max-w-6xl">
        {/* The frozen arena the cards orbit over; after the carousel, the
            vapour rising off the ice and the ground fog rolling over the rim,
            both in front of the cards so the mist reads against their dark
            art. Pure decoration, click-through. */}
        <Image src={stage} alt="" aria-hidden sizes={ARENA_SIZES} className={ARENA_BOX} />
        <CircularCarousel
          items={items}
          ariaLabel={t.nav.modes}
          preset="orbit"
          intro="rise"
          cardWidth={180}
          aspectRatio={ART_ASPECT}
          gap={76}
          tilt={-8}
          perspective={2600}
          speed={12}
          cornerRadius={0}
          fadeColor="#DADADA"
          depthFade={0.7}
          captions
        />
        <Image
          src={vaporBack}
          alt=""
          aria-hidden
          sizes={ARENA_SIZES}
          className={`${AIR_BOX} ${AIR_MASK} animate-vapor-rise motion-reduce:animate-none`}
        />
        <Image
          src={fogFront}
          alt=""
          aria-hidden
          sizes={ARENA_SIZES}
          className={`${AIR_BOX} ${AIR_MASK} animate-fog-drift motion-reduce:animate-none`}
        />
      </div>

      <div className="mt-3 flex justify-center">
        <a
          href={APP_URL}
          className="microlabel group inline-flex items-center gap-3 text-[11px] uppercase tracking-[0.25em] text-black/80 transition-colors duration-300 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
        >
          <span
            aria-hidden
            className="h-px w-8 bg-black/40 transition-all duration-300 group-hover:w-12 group-hover:bg-black"
          />
          {t.modes.playCta}
          <span
            aria-hidden
            className="h-px w-8 bg-black/40 transition-all duration-300 group-hover:w-12 group-hover:bg-black"
          />
        </a>
      </div>
    </EditorialSection>
  );
}
