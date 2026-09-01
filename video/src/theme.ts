/**
 * Film palette = frontend palette, copied from `web/src/app/globals.css`.
 * If the web theme changes, change it here too so the video doesn't slowly
 * drift into a product that looks different from the app.
 */
export const C = {
  /** Snowy night frame, the same color as the art border in bg.webp. */
  night: "#070c14",
  nightSoft: "#0e1520",

  /** Snow surfaces: cards, board cells, panels. */
  frost: "#f8fbff",
  snow: "#e8f1fb",
  ice: "#cbdff2",
  iceLine: "#b3cfe8",

  /** Action & accent (glacier blue). */
  glacier: "#3a7cb8",
  glacierDeep: "#1d4d7d",
  glacierInk: "#0d2942",

  /** "Interrupt" accent, used exactly like the Nullify banner on the web. */
  amber: "#fbbf24",

  /**
   * Ink. Darker than `night` and deliberately not pure black.
   *
   * Used for the border and hard shadow on comic-style elements
   * (components/Comic.tsx). If it used `night`, the line would blend into
   * the background and the "printed on the page" effect would vanish -
   * what's left is just another web card with a soft shadow.
   */
  ink: "#03070d",
} as const;

/** Alpha helper so magic rgba() strings don't spread across every scene. */
export const alpha = (hex: string, a: number): string => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/*
 * The exact same fonts loaded by `web/src/app/layout.tsx`: Baloo 2 for
 * display, Nunito for body text, Geist Mono for whatever genuinely needs to
 * be monospace (contract addresses). Loaded via @remotion/google-fonts,
 * not via <link>, so rendering never starts before the font is ready -
 * otherwise the first few frames come out with a fallback font and the
 * result looks like a flicker in the finished video.
 */
import { loadFont as loadDisplay } from "@remotion/google-fonts/Baloo2";
import { loadFont as loadBody } from "@remotion/google-fonts/Nunito";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";
/*
 * Bungee doesn't exist on the web, and it shouldn't: it's a SIGNAGE
 * typeface, made to be read at a glance at small size and all caps. Used
 * ONLY for comic-style stamps and tags. Titles, body text, and the rest of
 * the product UI stay Baloo 2 / Nunito so the video and the app remain one
 * brand.
 */
import { loadFont as loadStamp } from "@remotion/google-fonts/Bungee";

/*
 * Weights and subsets are limited to what's actually used. Without this, a
 * single font alone pulls in 100+ files (every weight, every alphabet) on
 * EVERY frame that gets rendered - only adding render time, without
 * changing a single pixel.
 */
export const FONT = {
  display: loadDisplay("normal", { weights: ["700", "800"], subsets: ["latin"] }).fontFamily,
  body: loadBody("normal", { weights: ["600", "700"], subsets: ["latin"] }).fontFamily,
  mono: loadMono("normal", { weights: ["500", "600"], subsets: ["latin"] }).fontFamily,
  stamp: loadStamp("normal", { weights: ["400"], subsets: ["latin"] }).fontFamily,
} as const;
