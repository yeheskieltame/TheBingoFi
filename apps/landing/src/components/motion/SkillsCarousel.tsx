"use client";

import Image from "next/image";
import { useState } from "react";

import skillsCase from "@/assets/skills-case.webp";

import { FlexCarousel } from "@/components/motion/FlexCarousel";

export interface SkillSlide {
  readonly src: string;
  readonly name: string;
  readonly effect: string;
  readonly counter: string;
}

export interface SkillsCarouselProps {
  readonly skills: readonly SkillSlide[];
  readonly ariaLabel: string;
  readonly counterLabel: string;
  readonly chargeNote: string;
}

/**
 * The five skill artworks on a bending WebGL row, with the centred skill's
 * name, effect and counter printed underneath. That panel is the only place a
 * skill's text is rendered, and it is a polite live region, so turning the row
 * is announced — the canvas itself is `aria-hidden`.
 */
export function SkillsCarousel({ skills, ariaLabel, counterLabel, chargeNote }: SkillsCarouselProps) {
  const [active, setActive] = useState(0);
  // A clicked card grows up to 1.3×; the panel steps down by that growth
  // (0.15 × the card height) so the enlarged card never covers the name.
  const [focused, setFocused] = useState(false);
  const skill = skills[active] ?? skills[0];

  return (
    <div>
      {/* Full-bleed (cancels the section's side padding) so the row and its
          case never meet a hard edge: both are feathered into the page by
          masks instead of being clipped. */}
      {/* Height follows the viewport (whatever is left after the heading, the
          panel and the note), so the whole section fits one screen. */}
      <div className="relative -mx-6 h-[max(320px,calc(100svh-580px))] overflow-x-clip md:-mx-12 lg:-mx-16">
        {/* A frozen display case the cards stand in: an ice arch behind the
            row and a gold-trimmed ice ledge under it. Sized by HEIGHT, like
            the cards (cardHeight is a fraction of this box's height), so the
            ledge (62% down the art) always lands at the cards' feet (74% down
            the box): the art is 127% of the box tall, lifted 4.6%. Centred;
            wider than a narrow screen, it is clipped by the page and feathered
            at the sides. */}
        <Image
          src={skillsCase}
          alt=""
          aria-hidden
          sizes="(min-width: 768px) 1650px, 1100px"
          className="pointer-events-none absolute left-1/2 top-[-4.6%] h-[127%] w-auto max-w-none -translate-x-1/2 select-none [mask-image:linear-gradient(to_right,transparent,#000_6%,#000_94%,transparent)]"
        />
        <FlexCarousel
          items={skills.map((s) => ({ src: s.src, alt: s.name }))}
          ariaLabel={ariaLabel}
          preset="liquid"
          intro="rise"
          fit="square"
          cardHeight={0.48}
          gap={40}
          radius={10}
          autoplay
          interval={4}
          captureWheel={false}
          onChange={setActive}
          onFocusChange={setFocused}
          className="[filter:drop-shadow(0_0_14px_rgba(111,168,220,0.55))_drop-shadow(0_14px_18px_rgba(20,44,80,0.3))] [mask-composite:intersect] [mask-image:linear-gradient(to_right,transparent,#000_9%,#000_91%,transparent),linear-gradient(to_bottom,transparent,#000_14%,#000_86%,transparent)]"
        />
      </div>

      {skill && (
        <div
          aria-live="polite"
          className={`relative mx-auto mt-4 flex max-w-xl flex-col items-center gap-3 text-center transition-[padding] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none md:mt-6 ${focused ? "pt-10 md:pt-14" : ""}`}
        >
          {/* The card frames' own vocabulary, in miniature: an ice-blue rule
              either side of a gold diamond. */}
          <span aria-hidden className="flex items-center gap-3">
            <span className="h-px w-12 bg-gradient-to-r from-transparent to-[#6FA8DC]" />
            <span className="size-2 rotate-45 border border-[#C9A24A] bg-[#F6C453]/50" />
            <span className="h-px w-12 bg-gradient-to-l from-transparent to-[#6FA8DC]" />
          </span>
          <h3 key={skill.name} className="text-2xl font-medium md:text-3xl">
            {skill.name}
          </h3>
          <p className="text-sm font-light leading-[1.7] text-black/75 md:text-[15px]">{skill.effect}</p>
          <p className="text-sm font-light text-black/60">{`${counterLabel}: ${skill.counter}`}</p>
          <div className="mt-2 flex items-center gap-4">
            <span className="microlabel inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-[#6FA8DC]/50 bg-white/50 px-3 py-1 text-[10px] uppercase tracking-[0.15em] text-[#2F5E8F]">
              <span aria-hidden className="size-1.5 rotate-45 bg-[#F6C453]" />
              {chargeNote}
            </span>
            <span className="text-[12px] tabular-nums text-black/40">
              <span className="text-[#2F6FAE]">{String(active + 1).padStart(2, "0")}</span> /{" "}
              {String(skills.length).padStart(2, "0")}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
