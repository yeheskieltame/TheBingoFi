"use client";

import { useEffect } from "react";

import FilmOverlay from "@/components/FilmOverlay";
import { OPENING_SEEN_KEY } from "@/lib/openingFilm";

/**
 * The opening film, once per browser session. The root layout's inline head
 * script marks <html data-opening-seen> before first paint when it already
 * played (or the session started inside a live match), and globals.css hides
 * `.opening-film` under that mark - so a returning page never flashes it.
 */
export default function OpeningFilm() {
  useEffect(() => {
    try {
      sessionStorage.setItem(OPENING_SEEN_KEY, "1");
    } catch {
      // Storage blocked: the film just plays again next load.
    }
  }, []);

  return (
    <FilmOverlay
      src="/video/opening-angel.mp4"
      poster="/video/opening-angel-poster.webp"
      withSound
      className="opening-film"
      onDone={() => {
        document.documentElement.dataset.openingSeen = "";
      }}
    />
  );
}
