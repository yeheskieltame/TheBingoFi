"use client";

import { useEffect, useRef } from "react";

import { buildFrameBank, paintKeyedStill, type FrameBank } from "@/components/motion/frameBank";
import { useReducedMotionFlag } from "@/components/motion/useReducedMotionFlag";
import {
  HERO_FILM_FILTER,
  HERO_HEIGHT_VH,
  HERO_MEDIA_BLEND,
  LERP_TAU,
  OVERLAY_URL,
  SNAP,
  VIDEO_PROXY_PATH,
  VIDEO_URL,
  WATCHDOG_MS,
} from "@/lib/hero";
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

/** `HTMLMediaElement.HAVE_METADATA` — the duration is known; nothing is decoded yet. */
const HAVE_METADATA = 1;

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
const BEAT_LABEL = "microlabel text-[11px] tracking-[0.25em] uppercase";

/** The dark cards beats 3 and 4 print their body on. */
const BEAT_CARD = "bg-black/85 backdrop-blur-sm px-6 py-5 max-w-[340px] border border-white/5";

/**
 * Whether the browser has been told to spend as few bytes as it can.
 *
 * `NetworkInformation` is not in TypeScript's DOM library and is absent in
 * Safari and Firefox, so the read is narrowed here rather than declared
 * globally: an undefined `connection` is simply "not asked for less".
 * Must never run during render — `navigator` does not exist on the server.
 */
function prefersLessData(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return connection?.saveData === true;
}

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

    // A fresh run of this effect reuses the same <video> node — only the
    // effect, not the element, remounts when `reducedMotion` flips — so a
    // session that turns reduced motion off after turning it on would
    // otherwise inherit `preload="auto"` from the previous run's
    // `releaseToElement()`: React does not reapply a JSX attribute to an
    // already-mounted node whose value it did not change. Set it explicitly
    // here instead of relying on the attribute (N-2).
    if (!reducedMotion) video.preload = "metadata";

    /** The scroll position where the pin engages, and where it lets go. */
    let start = 0;
    let end = 0;
    /** Where the scroll says the film should be, and where it actually is (s). */
    let target = 0;
    let current = 0;

    let bank: FrameBank | null = null;
    const abort = new AbortController();
    /** Whether the `<video>` element has been promoted to the whole file. */
    let elementOwnsPicture = false;

    /**
     * The `<video>` element is never shown directly (Phase 7b revision 4
     * correction) — `mix-blend-mode: multiply` on it (`lib/hero.ts`'s
     * `HERO_MEDIA_BLEND`) turned out not to reliably resolve against the
     * fixed sky at all (measured directly across repeated page loads; see
     * `frameBank.ts`'s `paintKeyedStill` for the full account). Every time
     * the element reports a newly decoded frame, this keys that frame into
     * the SAME canvas the frame bank itself paints into and shows the canvas
     * instead: correct alpha compositing against the sky, at the frame's own
     * true brightness, with no blend maths to fail. The film starts
     * transparent (both elements at `opacity: 0` from their JSX) so the pin
     * never flashes a bare rectangle over the page while it loads; this is
     * the first thing that can turn it visible.
     *
     * A no-op once the bank owns the picture (`bank.isReady()`) — from then
     * on nothing seeks the element again (`paint`, below), so this simply
     * stops being called in practice; the guard only matters for one seek
     * that was already in flight when the bank became ready.
     *
     * Registered before anything below has a chance to trigger the first
     * seek (`onMetadata`'s explicit `currentTime = 0`, or reduced motion's
     * `releaseToElement`), so that very first frame is caught too, and never
     * removed except on unmount — unlike the one-shot reveal it replaces,
     * scrubbing keeps asking the element for new frames for as long as no
     * bank is available to take over.
     */
    const paintVideoFrame = () => {
      if (bank?.isReady()) return;
      if (video.readyState < HAVE_CURRENT_DATA) return;
      if (paintKeyedStill(canvas, video)) {
        // `data-picture-source` (also set by the frame bank's own `draw`,
        // `frameBank.ts`) is read by the e2e suite, not by any styling —
        // `canvas.style.opacity` alone stopped being able to tell the two
        // apart the moment this function started making it "1" too. Real
        // consequence, not just a test hook: the native-seek path this
        // function runs on is measurably slower per frame than the bank's
        // own `draw` (a network round trip per seek vs. a `drawImage` from
        // an already-decoded bitmap), so anything that needs to know WHICH
        // is currently painting — this suite's rewind-and-compare assertion
        // is the one case in the app that does — needs a real answer, not
        // an opacity check that is now "1" either way.
        canvas.dataset.pictureSource = "video";
        canvas.style.opacity = "1";
        video.style.opacity = "0";
      } else {
        // No 2D context somehow; the raw, ungraded picture beats none at all.
        video.style.opacity = "1";
      }
    };
    video.addEventListener("loadeddata", paintVideoFrame);
    video.addEventListener("seeked", paintVideoFrame);
    // The element may already be ready by the time this effect runs (a warm
    // cache decodes faster than hydration), in which case no event is coming.
    if (video.readyState >= HAVE_CURRENT_DATA) paintVideoFrame();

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
      // lands on the frame the visitor is actually looking at. The bank's own
      // `draw` now also carries the studio-floor key (`frameBank.ts`'s
      // `keyStudioFloor`, baked into each stored still), so there is nothing
      // left for `paint` itself to mask or grade — the `<video>` element
      // seeked below is likewise never shown raw; `paintVideoFrame` keys it
      // into the same canvas the bank uses (see that function's own comment).
      bank?.draw(time);

      if (bank?.isReady()) {
        // Once the bank owns the picture nothing seeks the element again, so
        // `paintVideoFrame` naturally stops firing too — but a seek already
        // in flight when the bank became ready could still land after this
        // point, so the element is hidden explicitly rather than left to
        // however that race resolves. `<video>` is only ever visible again
        // if the bank were torn down — see `dispose`.
        video.style.opacity = "0";
        return;
      }
      if (!video.seeking && Math.abs(video.currentTime - time) > SEEK_EPSILON) {
        try {
          video.currentTime = time;
        } catch {
          // Not seekable yet (or at all); the next frame tries again.
        }
      }
    };

    /**
     * Ask the element for the frame the scroll is on, bypassing `paint`'s
     * epsilon guard: at the top of the pin the drift is exactly zero, so the
     * guard would never seek and the hero would stay blank.
     */
    const demandFrame = () => {
      // Before metadata a seek is ignored; `onMetadata` calls back here.
      if (video.readyState < HAVE_METADATA) return;
      try {
        video.currentTime = current;
      } catch {
        // Not seekable yet; `preload="auto"` alone still decodes a first frame.
      }
    };

    /**
     * Hand the picture back to the `<video>` element (plan Adaptation 10).
     *
     * The element is rendered `preload="metadata"` rather than the reference's
     * `preload="auto"`, so the bank's own `fetch` of the same-origin proxy is
     * the only full download of the 11.7MB film a visit makes — `auto` bought
     * a second copy, on a second origin the HTTP cache cannot share it with.
     * That economy only holds while a bank is coming. When one is skipped
     * (reduced motion, no WebCodecs, a page that never finishes loading) or
     * gives up, the element is the picture again: it needs the whole file, and
     * it needs a seek before it paints anything at all, because
     * `preload="metadata"` leaves `readyState` at `HAVE_METADATA`.
     */
    const releaseToElement = () => {
      if (elementOwnsPicture) return;
      elementOwnsPicture = true;
      video.preload = "auto";
      demandFrame();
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
     * The bank is not always even attempted: a page whose `load` never fires,
     * or a film whose metadata never arrives, leaves the element sitting on
     * `preload="metadata"` waiting for something that is not coming. Give that
     * wait the same bound the bank's own build gets, then hand the picture
     * back.
     *
     * Declared before `buildBank` (N-8): every call site today runs well
     * after this line, but `buildBank` reads it via `clearTimeout`, and a
     * `const` read ahead of its own declaration is a TDZ `ReferenceError`
     * that neither `tsc` nor the rAF path would catch — ordering it this way
     * makes that mistake impossible to reintroduce.
     */
    const startupWatchdog = setTimeout(() => {
      if (!bank) releaseToElement();
    }, WATCHDOG_MS);

    /**
     * Build the frame bank once the page has finished loading and the film's
     * duration is known — never before, because it competes with the page's own
     * assets for bandwidth, and never at all when the visitor asked for less
     * motion or less data, or the browser has no WebCodecs.
     */
    const buildBank = () => {
      if (bank || reducedMotion) return;
      if (prefersLessData()) {
        /*
         * Data Saver (plan, Adaptation 12). This is the one skip that does NOT
         * promote the element: `releaseToElement()` would set `preload="auto"`
         * and pull the whole 11.7MB film down unprompted, which is precisely
         * what the visitor asked the browser not to do. `preload="metadata"`
         * plus the seeks `paint` already makes fetches only the byte ranges the
         * scroll actually visits, so the hero still scrubs — coarser, and for a
         * fraction of the bytes. Cancel the watchdog too, or it would promote
         * the element 45s from now for the same reason it exists.
         */
        clearTimeout(startupWatchdog);
        return;
      }
      if (typeof VideoDecoder === "undefined") {
        // No WebCodecs: there will never be a bank, so the element is it.
        releaseToElement();
        return;
      }
      if (!pageLoaded) return;
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      clearTimeout(startupWatchdog);
      bank = buildFrameBank({
        fetchUrl: VIDEO_PROXY_PATH,
        fallbackUrl: VIDEO_URL,
        duration,
        canvas,
        onReady: () => bank?.draw(current),
        onRevert: () => {
          releaseToElement();
          paint(current);
        },
        signal: abort.signal,
      });
    };

    const onPageLoad = () => {
      pageLoaded = true;
      // `load` is the last moment layout moves on its own (late fonts, the
      // overlay PNG), so the pin's start is worth measuring again here.
      onResize();
      buildBank();
    };

    const onMetadata = () => {
      onScroll();
      startLoop();
      buildBank();
      // Metadata is the earliest a seek can be honoured; if the element has
      // already been handed the picture, this is when it can paint one.
      if (elementOwnsPicture) {
        demandFrame();
      } else if (video.readyState < HAVE_CURRENT_DATA) {
        // Nothing else seeks the element while the bank builds — `paint`'s
        // epsilon guard is exactly zero at the top of the pin — so a UA that
        // honours `preload="metadata"` strictly never decodes a frame on its
        // own, and the pinned top shows the flat background for the whole
        // build window instead of frame 0. One explicit seek forces a
        // byte-range fetch and a decode without downloading the file (N-3).
        try {
          video.currentTime = 0;
        } catch {
          // Not seekable yet; nothing else can be done here.
        }
      }
    };

    measure();
    onScroll();
    if (reducedMotion) {
      // No loop and no bank, so nothing else will ever ask the element for a
      // picture — and if the setting was turned on mid-session, the element is
      // parked wherever the scrub left it while the previous run's canvas has
      // just been hidden by its `dispose()`. `current` is 0 here, so this both
      // gives the element the file and rewinds it to the first frame.
      releaseToElement();
    }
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
      video.removeEventListener("loadeddata", paintVideoFrame);
      video.removeEventListener("seeked", paintVideoFrame);
      if (frameHandle !== 0) cancelAnimationFrame(frameHandle);
      clearTimeout(startupWatchdog);
      abort.abort();
      bank?.dispose();
    };
  }, [reducedMotion]);

  return (
    <section ref={sectionRef} className="relative" style={{ height: `${HERO_HEIGHT_VH}vh` }}>
      {/* Transparent (Phase 7b revision 2 — it used to carry `.night-ground`,
          its own opaque star tile): the layout's fixed night-sky photo is
          this frame's real ground now, and the canvas below is keyed
          per-pixel precisely so that photo shows through the studio floor. */}
      <div className="sticky top-0 h-screen w-full overflow-hidden will-change-transform">
        {/* 1. The film. Never played, and never shown directly — the rAF loop
               scrubs `currentTime`, and every frame it decodes is keyed into
               the canvas below and shown from there instead
               (`ScrollVideoHero`'s `paintVideoFrame`, `frameBank.ts`'s
               `paintKeyedStill`) — see `lib/hero.ts`'s `HERO_MEDIA_BLEND`
               comment for why a `<video>`-side `mix-blend-mode` was tried
               first and dropped as the primary mechanism. `preload="metadata"`,
               not the reference's `auto`: the frame bank fetches the same
               file itself, and two full downloads of 11.7MB on two origins is
               a download too many. The engine promotes this to `auto` the
               moment it knows no bank is coming (Adaptation 10).
               `HERO_MEDIA_BLEND`/`HERO_FILM_FILTER` stay on this element only
               as the last-resort styling for the one case `paintVideoFrame`
               cannot key: no 2D canvas context at all — never observed, but
               cheaper than leaving that case fully unstyled. */}
        <video
          ref={videoRef}
          src={VIDEO_URL}
          // The CDN sends `Access-Control-Allow-Origin: *` (confirmed by
          // curl), but that only makes a `fetch()` of the file CORS-clean —
          // a `<video>` element fetches its own bytes separately, and
          // WITHOUT this attribute that fetch runs in "no-cors" mode, which
          // taints any canvas `paintVideoFrame` draws it into regardless of
          // what the server sends. `getImageData` on a tainted canvas throws
          // `SecurityError` — exactly the failure this attribute prevents.
          crossOrigin="anonymous"
          muted
          playsInline
          preload="metadata"
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover"
          style={{ opacity: 0, background: "#050a14", filter: HERO_FILM_FILTER, mixBlendMode: HERO_MEDIA_BLEND }}
        />

        {/* 2. The picture, whichever source is feeding it: transparent until
               something has painted it, and per-pixel transparent even once
               it has, because both `paintVideoFrame` and the frame bank's own
               `draw` write through `keyStudioFloor` — every frame this shows
               already has the studio floor keyed out, so it paints the
               figure at its own true brightness straight over the fixed sky,
               no blend mode and no grade. `paint` hides the `<video>` above
               outright once the bank is ready (its own comment has why), so
               this is never composited on top of it — always the sky. */}
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover transition-opacity duration-200"
          style={{ opacity: 0 }}
        />

        {/* 3. The cut-out overlay, above the type so the subject crosses it.
               No mask, no filter, no blend mode: the user's own words were
               that the figure must not be covered so it turns dark and ugly,
               and this PNG's own alpha channel already cuts the subject out —
               it needs no help hiding anything, and no grade the video/canvas
               need to settle a studio floor that this asset was never
               rendered with. */}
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
            <h1 className="select-none text-[17vw] font-black uppercase leading-[0.75] tracking-[-0.04em]">
              {/*
               * Tri-tone wordmark (Phase 7b, the mock): "THE" and "FI" in
               * cream, "BINGO" in a navy just light enough to read tone-on-
               * tone against the night ground. `headline` is pinned to the
               * literal string "THEBINGOFI" (`KO_INTENTIONALLY_LATIN` in
               * both dictionaries), so these are fixed offsets rather than a
               * wordmark-parsing routine — and their concatenation is
               * `headline` again, character for character, so the e2e
               * suite's `toHaveText(headline)` still holds.
               */}
              <span className="text-[#e9e4d6]">{headline.slice(0, 3)}</span>
              <span className="text-[#16294a]">{headline.slice(3, 8)}</span>
              <span className="text-[#e9e4d6]">{headline.slice(8)}</span>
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
          <p className="microlabel absolute bottom-6 left-6 text-[9px] uppercase leading-[1.8] tracking-[0.15em] text-[#e9e4d6]/80 md:bottom-8 md:left-10 md:text-[10px]">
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
            <p className={`${BEAT_LABEL} mb-5 text-[#e9e4d6]/60`}>{beats.origin.label}</p>
            <p className="text-base font-light leading-[1.7] text-[#e9e4d6]/85 md:text-lg">{beats.origin.body}</p>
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
            <p className={`${BEAT_LABEL} mb-3 text-white/50`}>{beats.premise.label}</p>
            <p className="text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{beats.premise.body}</p>
          </div>
        </div>

        <div ref={skillsRef} data-beat="skills" aria-hidden className={BEAT_LAYER} style={BEAT_REST}>
          <p className="absolute right-6 top-12 max-w-[320px] text-right text-sm font-light leading-[1.7] text-[#e9e4d6]/75 md:right-12 md:top-16 md:text-[15px] lg:right-16">
            {beats.skills.aside}
          </p>
          <div className={`absolute bottom-12 left-6 md:bottom-16 md:left-12 lg:left-16 ${BEAT_CARD}`}>
            <p className={`${BEAT_LABEL} mb-3 text-white/50`}>{beats.skills.label}</p>
            <p className="text-sm font-light leading-[1.7] text-white/75 md:text-[15px]">{beats.skills.body}</p>
          </div>
        </div>

        <div ref={findRef} data-beat="find" aria-hidden className={`${BEAT_LAYER} flex items-center`} style={BEAT_REST}>
          <h2 className="display-heading select-none pl-6 text-[20vw] font-black uppercase leading-[0.82] tracking-[-0.03em] text-[#e9e4d6] md:pl-12 md:text-[15vw] lg:pl-16">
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
