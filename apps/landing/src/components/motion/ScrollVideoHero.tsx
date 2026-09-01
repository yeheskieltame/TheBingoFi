"use client";

import { useEffect, useRef } from "react";

import { HERO_HEIGHT_VH, OVERLAY_URL, VIDEO_URL } from "@/lib/hero";

export interface ScrollVideoHeroProps {
  /** The `<h1>` — the wordmark itself (phase plan, Adaptation 3). */
  readonly headline: string;
  /** The bottom-left caption, one entry per printed line. */
  readonly caption: readonly string[];
  readonly beats: {
    origin: { label: string; body: string };
    premise: { label: string; body: string };
    skills: { aside: string; label: string; body: string };
    find: readonly string[];
  };
}

/** `HTMLMediaElement.HAVE_CURRENT_DATA` — the first frame is decoded and paintable. */
const HAVE_CURRENT_DATA = 2;

/** Every beat starts one viewport below the pin, invisible and untouchable. */
const BEAT_REST = { opacity: 0, pointerEvents: "none", transform: "translateY(100%)" } as const;

/** The four beats share one shell: full-bleed, above the film, moved only by JS. */
const BEAT_LAYER = "absolute inset-0 z-20 will-change-transform";

/** Micro-label above a beat's body, on the light ground and on a dark card. */
const BEAT_LABEL = "text-[11px] tracking-[0.25em] uppercase";

/** The dark cards beats 3 and 4 print their body on. */
const BEAT_CARD = "bg-black/85 backdrop-blur-sm px-6 py-5 max-w-[340px] border border-white/5";

/**
 * The pinned hero: five viewports of scroll spent on one screen. A fullscreen
 * film runs beneath a giant black wordmark, and four editorial beats travel up
 * through the frame as the visitor scrolls.
 *
 * **This task builds the still.** Every layer, every class and every word is
 * final; what is missing is the engine — the scroll listener, the rAF loop and
 * the WebCodecs frame bank that scrub the film and drive the beats (Task 2).
 * Until then the video holds frame 0, the wordmark stays put, and the beats
 * rest one viewport below the fold at `opacity: 0`, exactly where the engine
 * will pick them up.
 *
 * The `<video>` starts transparent and is revealed the moment it has a frame to
 * show, so the pin never flashes a black rectangle over the `#DADADA` page.
 */
export function ScrollVideoHero({ headline, caption, beats }: ScrollVideoHeroProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const reveal = () => {
      video.style.opacity = "1";
    };
    // The element may already be ready by the time this effect runs (a warm
    // cache decodes faster than hydration), in which case no event is coming.
    if (video.readyState >= HAVE_CURRENT_DATA) reveal();
    video.addEventListener("loadeddata", reveal);
    video.addEventListener("seeked", reveal);

    return () => {
      video.removeEventListener("loadeddata", reveal);
      video.removeEventListener("seeked", reveal);
    };
  }, []);

  return (
    <section className="relative" style={{ height: `${HERO_HEIGHT_VH}vh` }}>
      <div className="sticky top-0 h-screen w-full overflow-hidden bg-[#DADADA] will-change-transform">
        {/* 1. The film. Never played — Task 2 scrubs `currentTime` by scroll. */}
        <video
          ref={videoRef}
          src={VIDEO_URL}
          muted
          playsInline
          preload="auto"
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover"
          style={{ opacity: 0, background: "#DADADA" }}
        />

        {/* 2. The frame bank's canvas, painted and faded in by Task 2. */}
        <canvas
          width={1280}
          height={720}
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover transition-opacity duration-200"
          style={{ opacity: 0 }}
        />

        {/* 3. The cut-out overlay, above the type so the subject crosses it. */}
        <div className="pointer-events-none absolute inset-0 z-30">
          {/* eslint-disable-next-line @next/next/no-img-element -- a hotlinked
              third-party asset on a host that is not in `images.remotePatterns`;
              `next/image` would proxy and re-encode a 1920×1080 RGBA cut-out
              whose alpha the composite depends on. Replaced by a local Remotion
              render later (see src/lib/hero.ts). */}
          <img src={OVERLAY_URL} alt="" aria-hidden className="h-full w-full object-cover" />
        </div>

        {/* 4. The wordmark. Below the overlay on purpose: the cut-out subject
               has to cross the type, which is the whole composition. */}
        <div className="absolute inset-0 z-10 flex flex-col">
          <div className="mt-12 flex justify-center md:mt-14">
            {/*
             * 17vw, not the reference's 20/22vw: ten letters instead of eight.
             * Measured in Inter Tight Black at 390/768/1440, "THEBINGOFI" is
             * 94.3 vw wide at this size — inside the 96 vw budget at every
             * width, and on a 1440 screen its two edges land on 40.9 px and
             * 1399.1 px, i.e. flush with the bar's own `px-10` gutters. One
             * step up (18vw) is 99.9 vw and has no air left at all.
             */}
            <h1 className="select-none text-[17vw] font-black uppercase leading-[0.75] tracking-[-0.04em] text-black">
              {headline}
            </h1>
          </div>
        </div>

        {/*
         * 4b. The caption, in its own layer ABOVE the overlay rather than
         * beside the wordmark under it. `object-cover` crops the 16:9 overlay
         * hard on a portrait screen, and at 390 × 844 the bottom-left corner
         * lands inside the subject's opaque area — which swallowed the page's
         * only sentence whole. The wordmark keeps the reference's z-10 so the
         * subject still crosses it; only the 9 px caption is lifted clear.
         *
         * Task 2: this and the wordmark layer are one object. `applyPositions`
         * has to write the same `heroScroll` opacity and translate to BOTH.
         */}
        <div className="pointer-events-none absolute inset-0 z-40">
          <p className="absolute bottom-6 left-6 text-[9px] uppercase leading-[1.8] tracking-[0.15em] text-black/80 md:bottom-8 md:left-10 md:text-[10px]">
            {caption.map((line, index) => (
              <span key={line}>
                {line}
                {index < caption.length - 1 && <br />}
              </span>
            ))}
          </p>
        </div>

        {/* 5. The four beats, at rest until Task 2's engine moves them. */}
        <div
          data-beat="origin"
          className={`${BEAT_LAYER} flex flex-col justify-start p-6 md:p-12 lg:p-16`}
          style={BEAT_REST}
        >
          <div className="mt-12 max-w-md md:mt-20">
            <p className={`${BEAT_LABEL} mb-5 text-black/50`}>{beats.origin.label}</p>
            <p className="text-base font-light leading-[1.7] text-black/85 md:text-lg">{beats.origin.body}</p>
          </div>
        </div>

        <div
          data-beat="premise"
          className={`${BEAT_LAYER} flex items-start justify-end p-6 pt-20 md:p-12 md:pt-28 lg:p-16`}
          style={BEAT_REST}
        >
          <div className={BEAT_CARD}>
            <p className={`${BEAT_LABEL} mb-3 text-white/40`}>{beats.premise.label}</p>
            <p className="text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{beats.premise.body}</p>
          </div>
        </div>

        <div data-beat="skills" className={BEAT_LAYER} style={BEAT_REST}>
          <p className="absolute right-6 top-12 max-w-[320px] text-right text-sm font-light leading-[1.7] text-black/75 md:right-12 md:top-16 md:text-[15px] lg:right-16">
            {beats.skills.aside}
          </p>
          <div className={`absolute bottom-12 left-6 md:bottom-16 md:left-12 lg:left-16 ${BEAT_CARD}`}>
            <p className={`${BEAT_LABEL} mb-3 text-white/40`}>{beats.skills.label}</p>
            <p className="text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{beats.skills.body}</p>
          </div>
        </div>

        <div data-beat="find" className={`${BEAT_LAYER} flex items-center`} style={BEAT_REST}>
          <h2 className="select-none pl-6 text-[20vw] font-black uppercase leading-[0.82] tracking-[-0.03em] text-neutral-900 md:pl-12 md:text-[15vw] lg:pl-16">
            {beats.find.map((line, index) => (
              <span key={line}>
                {line}
                {index < beats.find.length - 1 && <br />}
              </span>
            ))}
          </h2>
        </div>
      </div>
    </section>
  );
}
