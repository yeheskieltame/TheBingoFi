"use client";

import { useEffect, useRef, useState } from "react";
import { LuVolume2, LuVolumeX } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

export interface FilmOverlayProps {
  /** H.264 mp4 under public/video. */
  readonly src: string;
  readonly poster: string;
  /** Offer a sound toggle (the clip has an audio track). Playback always starts muted - browsers only autoplay silence. */
  readonly withSound?: boolean;
  /** Extra class on the overlay root (the opening uses it to stay hidden once seen, globals.css). */
  readonly className?: string;
  /** Fired once the overlay has faded out, whether the clip ended or was skipped. */
  readonly onDone?: () => void;
}

/** The fade out, on the motion vocabulary's 650ms ease. */
const FADE_MS = 650;

/**
 * Dumb: a full-screen cinematic clip over the app - the opening film and the
 * victory film. Tap anywhere or press Skip to leave early. It only starts
 * playing when it is actually on screen, so a copy hidden by CSS (an opening
 * already seen this session) never downloads the clip.
 */
export default function FilmOverlay({ src, poster, withSound = false, className = "", onDone }: FilmOverlayProps) {
  const t = strings[useLocale()];
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  const [muted, setMuted] = useState(true);
  // The caller may re-render every frame (the win sequence does); a ref keeps
  // that from restarting the fade timer below.
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    const root = rootRef.current;
    const video = videoRef.current;
    if (!root || !video || getComputedStyle(root).display === "none") return;
    // Autoplay can still be refused (data saver, a strict policy, a codec the
    // browser lacks): the poster is not worth a stuck screen, so a refusal
    // ends the film. An AbortError is only a newer play() call taking over.
    video.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) setLeaving(true);
    });
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => {
      setGone(true);
      onDoneRef.current?.();
    }, FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  if (gone) return null;

  function toggleSound(event: React.MouseEvent) {
    event.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    video.muted = !muted;
    setMuted(!muted);
  }

  return (
    <div
      ref={rootRef}
      role="presentation"
      onClick={() => setLeaving(true)}
      style={{ transitionDuration: `${FADE_MS}ms` }}
      className={`fixed inset-0 z-[70] grid cursor-pointer place-items-center bg-hall-deep transition-opacity ease-[cubic-bezier(0.4,0,0.2,1)] ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      } ${className}`}
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        muted
        playsInline
        preload="none"
        onEnded={() => setLeaving(true)}
        className="size-full object-cover"
      />
      <div className="absolute bottom-6 right-6 flex items-center gap-2 sm:bottom-8 sm:right-8">
        {withSound && (
          <button
            type="button"
            onClick={toggleSound}
            aria-label={t.sound.aria}
            className="flex items-center gap-1.5 rounded-full bg-hall-deep/70 px-4 py-2 font-display text-xs font-semibold text-cream ring-1 ring-gold/40 backdrop-blur-sm transition-colors hover:ring-gold"
          >
            {muted ? <LuVolumeX aria-hidden className="size-4" /> : <LuVolume2 aria-hidden className="size-4" />}
            {muted ? t.sound.off : t.sound.on}
          </button>
        )}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setLeaving(true);
          }}
          className="rounded-full bg-hall-deep/70 px-5 py-2 font-regal text-xs font-bold uppercase tracking-[0.25em] text-gold-bright ring-1 ring-gold/40 backdrop-blur-sm transition-colors hover:ring-gold"
        >
          {t.film.skip}
        </button>
      </div>
    </div>
  );
}
