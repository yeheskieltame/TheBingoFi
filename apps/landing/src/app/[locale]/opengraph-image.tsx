import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { brandVocabulary } from "@thebingofi/i18n";
import { isLocale, LOCALES } from "@thebingofi/i18n/locale";

import { getDictionary } from "@/i18n";
import type { LocaleParams } from "@/lib/routeTypes";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Next resolves `alt` once per module, not once per param, so it cannot follow
 * the URL's locale. English is the default locale and the x-default target, so
 * its `meta.ogAlt` is the one that describes the card everywhere.
 */
export const alt = getDictionary("en").meta.ogAlt;

// Prerender one card per locale alongside the pages (see layout.tsx).
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

/** The page's night ground and its two inks (Phase 7b — see `globals.css`'s `.night-ground`). */
const GROUND = "#050a14";
const GROUND_TOP = "#0a1526";
const CREAM = "#e9e4d6";
const NAVY = "#16294a";

/** The Inter Tight Black the page sets its wordmark in (`layout.tsx`). */
const FONT_CSS_URL = "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@900&display=swap";

/**
 * The card is the page's own type, so it wants the page's own face. Google
 * serves the TTF behind a CSS file, and only to a browser-ish user agent.
 *
 * This is a build-time fetch on a route that is prerendered, so a failure must
 * not take the build with it: on any error the card is drawn in Satori's
 * built-in sans instead. That is also what draws the Hangul either way — the
 * subset is fetched per glyph run by `next/og` itself, and a Latin-only base
 * font does not change that.
 */
async function loadDisplayFont(): Promise<ArrayBuffer | undefined> {
  try {
    const css = await fetch(FONT_CSS_URL, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; TheBingoFi build)" },
    }).then((response) => (response.ok ? response.text() : ""));
    const url = /src: url\((https:\/\/[^)]+\.ttf)\)/.exec(css)?.[1];
    if (!url) return undefined;
    const font = await fetch(url);
    return font.ok ? await font.arrayBuffer() : undefined;
  } catch (error) {
    console.warn("[opengraph-image] Inter Tight unavailable, falling back to the built-in sans", error);
    return undefined;
  }
}

export default async function OpengraphImage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const display = await loadDisplayFont();
  // The page tightens its micro-labels on the Korean side (`globals.css`);
  // the card follows, so Hangul does not read as spaced syllables here either.
  const tracking = locale === "ko" ? 0.08 : 0.25;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        // The card's own night ground (Phase 7b): a flat top-to-bottom blend
        // rather than `.night-ground`'s star field — Satori renders a
        // gradient cleanly, but six tiled `radial-gradient`s is the kind of
        // CSS this renderer (not a browser) is not guaranteed to reproduce.
        background: `linear-gradient(to bottom, ${GROUND_TOP}, ${GROUND} 60%)`,
        padding: 72,
        fontFamily: display ? "Inter Tight" : "sans-serif",
      }}
    >
      {/* The bar's own micro-type, at the card's scale. */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 20,
          letterSpacing: 20 * tracking,
          textTransform: "uppercase",
          color: "rgba(233,228,214,0.8)",
        }}
      >
        <div style={{ display: "flex" }}>{t.bar.season}</div>
        <div style={{ display: "flex" }}>{t.bar.year}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        {/* The wordmark, tri-toned exactly as the hero sets it: "THE" and "FI"
            in cream, "BINGO" in navy. `t.hero.headline` is pinned to the
            literal "THEBINGOFI" (`KO_INTENTIONALLY_LATIN`), so these are the
            hero's own fixed offsets, not a parsing routine. */}
        <div
          style={{
            display: "flex",
            fontSize: 186,
            fontWeight: 900,
            letterSpacing: 186 * -0.04,
            lineHeight: 0.75,
            textTransform: "uppercase",
          }}
        >
          <span style={{ color: CREAM }}>{t.hero.headline.slice(0, 3)}</span>
          <span style={{ color: NAVY }}>{t.hero.headline.slice(3, 8)}</span>
          <span style={{ color: CREAM }}>{t.hero.headline.slice(8)}</span>
        </div>
        <div
          style={{ display: "flex", width: "100%", height: 1, background: "rgba(233,228,214,0.2)", marginTop: 36 }}
        />
        <div
          style={{
            display: "flex",
            marginTop: 24,
            fontSize: 22,
            letterSpacing: 22 * tracking,
            textTransform: "uppercase",
            color: "rgba(233,228,214,0.8)",
          }}
        >
          {brandVocabulary[locale].tagline}
        </div>
      </div>
    </div>,
    display ? { ...size, fonts: [{ name: "Inter Tight", data: display, weight: 900, style: "normal" }] } : size,
  );
}
