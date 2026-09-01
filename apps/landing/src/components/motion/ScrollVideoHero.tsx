"use client";

import { useEffect, useRef } from "react";

import { buildFrameBank, type FrameBank } from "@/components/motion/frameBank";
import { useReducedMotionFlag } from "@/components/motion/useReducedMotionFlag";
import { HERO_HEIGHT_VH, LERP_TAU, OVERLAY_URL, SNAP, VIDEO_PROXY_PATH, VIDEO_URL } from "@/lib/hero";
import { beatState, heroScroll, overlayOpacity, progressFor, smoothingFor } from "@/lib/scrub";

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

/** The longest frame the smoothing will honour (s): a backgrounded tab must not jump. */
const MAX_FRAME_SECONDS = 0.1;

/** How far the video may drift from the scrub target before it is worth a seek (s). */
const SEEK_EPSILON = 0.01;

/** How far the wordmark drifts up (%) as it fades out. */
const HERO_DRIFT_PERCENT = -30;

/** Every beat starts one viewport below the pin, invisible, inert and unspoken. */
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
 * through the frame as the visitor scrolls (reference §5a–§5e).
 *
 * **The engine deliberately never touches React state.** A scroll listener and
 * one rAF loop compute the numbers in `lib/scrub.ts` and assign them straight
 * to `style` through refs; a re-render per scroll event would cost more than
 * everything else on the page put together. The server therefore renders the
 * still at turn 0 — wordmark up, beats parked below the fold — and the effects
 * take over after hydration, so there is nothing to mismatch.
 *
 * Scrubbing is smoothed rather than tracked exactly: the playback time chases
 * the scroll target exponentially (`LERP_TAU`), which gives the film weight and
 * hides the decoder's latency. The picture comes from the WebCodecs frame bank
 * when it is available and from `video.currentTime` seeking when it is not —
 * the two are interchangeable, and the hero is complete either way.
 */
export function ScrollVideoHero({ headline, caption, beats }: ScrollVideoHeroProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Two layers, one object: the caption was lifted above the overlay so a
  // portrait crop cannot swallow it, so `applyPositions` has to move both.
  const wordmarkRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const originRef = useRef<HTMLDivElement>(null);
  const premiseRef = useRef<HTMLDivElement>(null);
  const skillsRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLDivElement>(null);

  const reducedMotion = useReducedMotionFlag();

  // The film starts transparent so the pin never flashes a black rectangle over
  // the page while it loads. One reveal, then the listeners retire — the scrub
  // fires `seeked` continuously and this must not become a per-frame write.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const reveal = () => {
      video.style.opacity = "1";
      video.removeEventListener("loadeddata", reveal);
      video.removeEventListener("seeked", reveal);
    };
    video.addEventListener("loadeddata", reveal);
    video.addEventListener("seeked", reveal);
    // The element may already be ready by the time this effect runs (a warm
    // cache decodes faster than hydration), in which case no event is coming.
    if (video.readyState >= HAVE_CURRENT_DATA) reveal();

    return () => {
      video.removeEventListener("loadeddata", reveal);
      video.removeEventListener("seeked", reveal);
    };
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const heroLayers = [wordmarkRef.current, captionRef.current].filter((layer) => layer !== null);
    const beatLayers = [originRef.current, premiseRef.current, skillsRef.current, findRef.current].filter(
      (layer) => layer !== null,
    );
    if (!section || !video || !canvas || !overlay || heroLayers.length !== 2 || beatLayers.length !== 4) return;

    /** The scroll position where the pin engages, and where it lets go. */
    let start = 0;
    let end = 0;
    /** Where the scroll says the film should be, and where it actually is (s). */
    let target = 0;
    let current = 0;

    let bank: FrameBank | null = null;
    const abort = new AbortController();

    /** Reference §5b: the pin owns everything between its top and its last screen. */
    const measure = () => {
      start = window.scrollY + section.getBoundingClientRect().top;
      end = start + section.offsetHeight - window.innerHeight;
    };

    /** Reference §5c. The only place this component writes layout. */
    const applyPositions = (progress: number, scrollPx: number) => {
      const hero = heroScroll(progress);
      const drift = `translateY(${(1 - hero) * HERO_DRIFT_PERCENT}%)`;
      for (const layer of heroLayers) {
        layer.style.opacity = String(hero);
        layer.style.transform = drift;
      }

      overlay.style.opacity = String(overlayOpacity(scrollPx));

      for (const [index, layer] of beatLayers.entries()) {
        const { t, opacity, pointerEvents } = beatState(index, progress);
        layer.style.transform = `translateY(${t * 100}%)`;
        layer.style.opacity = String(opacity);
        layer.style.pointerEvents = pointerEvents;
        // A beat outside the frame is invisible and untouchable; it has to be
        // unreadable too, or a screen reader recites all four at once.
        if (opacity === 1) layer.removeAttribute("aria-hidden");
        else layer.setAttribute("aria-hidden", "true");
      }
    };

    const onScroll = () => {
      const scrollY = window.scrollY;
      const progress = progressFor(scrollY, start, end);
      const duration = video.duration;
      target = progress * (Number.isFinite(duration) ? duration : 0);
      applyPositions(progress, Math.max(0, scrollY - start));
    };

    const onResize = () => {
      measure();
      onScroll();
    };

    /**
     * Put the film on `time`. The bank paints when it can; otherwise the video
     * element seeks itself, guarded so a seek already in flight is never
     * interrupted and a sub-frame difference never asks for one.
     */
    const paint = (time: number) => {
      // Told either way: the bank remembers the wanted time so its first paint
      // lands on the frame the visitor is actually looking at.
      bank?.draw(time);
      if (bank?.isReady()) return;
      if (!video.seeking && Math.abs(video.currentTime - time) > SEEK_EPSILON) {
        try {
          video.currentTime = time;
        } catch {
          // Not seekable yet (or at all); the next frame tries again.
        }
      }
    };

    let frameHandle = 0;
    let previous = 0;
    const tick = (now: number) => {
      frameHandle = requestAnimationFrame(tick);
      const dt = previous === 0 ? 0 : Math.min(MAX_FRAME_SECONDS, (now - previous) / 1000);
      previous = now;
      current += (target - current) * smoothingFor(dt, LERP_TAU);
      if (Math.abs(target - current) < SNAP) current = target;
      paint(current);
    };

    /**
     * Reduced motion pins the film to frame 0 (plan, Adaptation 9), and a film
     * that never moves needs no render loop — the beats still travel, because
     * they are the page's content and only the video is stilled.
     */
    const startLoop = () => {
      if (frameHandle !== 0 || reducedMotion) return;
      previous = 0;
      frameHandle = requestAnimationFrame(tick);
    };

    let pageLoaded = document.readyState === "complete";

    /**
     * Build the frame bank once the page has finished loading and the film's
     * duration is known — never before, because it competes with the page's own
     * assets for bandwidth, and never at all when the visitor asked for less
     * motion or the browser has no WebCodecs.
     */
    const buildBank = () => {
      if (bank || reducedMotion || !pageLoaded) return;
      if (typeof VideoDecoder === "undefined") return;
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      bank = buildFrameBank({
        fetchUrl: VIDEO_PROXY_PATH,
        fallbackUrl: VIDEO_URL,
        duration,
        canvas,
        onReady: () => bank?.draw(current),
        onRevert: () => paint(current),
        signal: abort.signal,
      });
    };

    const onPageLoad = () => {
      pageLoaded = true;
      buildBank();
    };

    const onMetadata = () => {
      onScroll();
      startLoop();
      buildBank();
    };

    measure();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    window.addEventListener("load", onPageLoad);
    video.addEventListener("loadedmetadata", onMetadata);
    // Metadata can arrive before hydration does, in which case the event is gone.
    if (Number.isFinite(video.duration) && video.duration > 0) onMetadata();

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("load", onPageLoad);
      video.removeEventListener("loadedmetadata", onMetadata);
      if (frameHandle !== 0) cancelAnimationFrame(frameHandle);
      abort.abort();
      bank?.dispose();
    };
  }, [reducedMotion]);

  return (
    <section ref={sectionRef} className="relative" style={{ height: `${HERO_HEIGHT_VH}vh` }}>
      <div className="sticky top-0 h-screen w-full overflow-hidden bg-[#DADADA] will-change-transform">
        {/* 1. The film. Never played — the rAF loop scrubs `currentTime`. */}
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

        {/* 2. The frame bank's canvas: transparent until the bank owns the picture. */}
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover transition-opacity duration-200"
          style={{ opacity: 0 }}
        />

        {/* 3. The cut-out overlay, above the type so the subject crosses it. */}
        <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-30">
          {/* eslint-disable-next-line @next/next/no-img-element -- a hotlinked
              third-party asset on a host that is not in `images.remotePatterns`;
              `next/image` would proxy and re-encode a 1920×1080 RGBA cut-out
              whose alpha the composite depends on. Replaced by a local Remotion
              render later (see src/lib/hero.ts). */}
          <img src={OVERLAY_URL} alt="" aria-hidden className="h-full w-full object-cover" />
        </div>

        {/* 4. The wordmark. Below the overlay on purpose: the cut-out subject
               has to cross the type, which is the whole composition. */}
        <div ref={wordmarkRef} data-hero-layer="wordmark" className="absolute inset-0 z-10 flex flex-col">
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
         * It moves with the wordmark: `applyPositions` writes the same
         * `heroScroll` opacity and the same drift to both layers.
         */}
        <div ref={captionRef} data-hero-layer="caption" className="pointer-events-none absolute inset-0 z-40">
          <p className="absolute bottom-6 left-6 text-[9px] uppercase leading-[1.8] tracking-[0.15em] text-black/80 md:bottom-8 md:left-10 md:text-[10px]">
            {caption.map((line, index) => (
              <span key={line}>
                {line}
                {index < caption.length - 1 && <br />}
              </span>
            ))}
          </p>
        </div>

        {/* 5. The four beats. They render at rest — parked one viewport below
               the pin and hidden from assistive tech, which is exactly their
               state at scroll 0 — and the engine moves them from there. */}
        <div
          ref={originRef}
          data-beat="origin"
          aria-hidden
          className={`${BEAT_LAYER} flex flex-col justify-start p-6 md:p-12 lg:p-16`}
          style={BEAT_REST}
        >
          <div className="mt-12 max-w-md md:mt-20">
            <p className={`${BEAT_LABEL} mb-5 text-black/50`}>{beats.origin.label}</p>
            <p className="text-base font-light leading-[1.7] text-black/85 md:text-lg">{beats.origin.body}</p>
          </div>
        </div>

        <div
          ref={premiseRef}
          data-beat="premise"
          aria-hidden
          className={`${BEAT_LAYER} flex items-start justify-end p-6 pt-20 md:p-12 md:pt-28 lg:p-16`}
          style={BEAT_REST}
        >
          <div className={BEAT_CARD}>
            <p className={`${BEAT_LABEL} mb-3 text-white/40`}>{beats.premise.label}</p>
            <p className="text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{beats.premise.body}</p>
          </div>
        </div>

        <div ref={skillsRef} data-beat="skills" aria-hidden className={BEAT_LAYER} style={BEAT_REST}>
          <p className="absolute right-6 top-12 max-w-[320px] text-right text-sm font-light leading-[1.7] text-black/75 md:right-12 md:top-16 md:text-[15px] lg:right-16">
            {beats.skills.aside}
          </p>
          <div className={`absolute bottom-12 left-6 md:bottom-16 md:left-12 lg:left-16 ${BEAT_CARD}`}>
            <p className={`${BEAT_LABEL} mb-3 text-white/40`}>{beats.skills.label}</p>
            <p className="text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{beats.skills.body}</p>
          </div>
        </div>

        <div ref={findRef} data-beat="find" aria-hidden className={`${BEAT_LAYER} flex items-center`} style={BEAT_REST}>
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
