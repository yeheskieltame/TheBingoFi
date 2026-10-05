import { readFile } from "node:fs/promises";
import { join } from "node:path";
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

/** The page's ground and its ink — the only two colours the site has. */
const GROUND = "#DADADA";
const INK = "#000000";

/**
 * The card is the page's own type, so it wants the page's own face: the bundled
 * Inter Tight Black (src/fonts, OFL; TTF because Satori can't read woff2). A
 * missing file falls back to Satori's built-in sans rather than failing the
 * prerender. Hangul is fetched per glyph run by `next/og` itself either way.
 */
async function loadDisplayFont(): Promise<ArrayBuffer | undefined> {
  try {
    const file = await readFile(join(process.cwd(), "src/fonts/inter-tight-900.ttf"));
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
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
        background: GROUND,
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
          color: "rgba(0,0,0,0.8)",
        }}
      >
        <div style={{ display: "flex" }}>{t.bar.season}</div>
        <div style={{ display: "flex" }}>{t.bar.year}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        {/* The wordmark, exactly as the hero sets it: black, tight, flush. */}
        <div
          style={{
            display: "flex",
            fontSize: 186,
            fontWeight: 900,
            letterSpacing: 186 * -0.04,
            lineHeight: 0.75,
            color: INK,
            textTransform: "uppercase",
          }}
        >
          {t.hero.headline}
        </div>
        <div style={{ display: "flex", width: "100%", height: 1, background: "rgba(0,0,0,0.2)", marginTop: 36 }} />
        <div
          style={{
            display: "flex",
            marginTop: 24,
            fontSize: 22,
            letterSpacing: 22 * tracking,
            textTransform: "uppercase",
            color: "rgba(0,0,0,0.8)",
          }}
        >
          {brandVocabulary[locale].tagline}
        </div>
      </div>
    </div>,
    display ? { ...size, fonts: [{ name: "Inter Tight", data: display, weight: 900, style: "normal" }] } : size,
  );
}
