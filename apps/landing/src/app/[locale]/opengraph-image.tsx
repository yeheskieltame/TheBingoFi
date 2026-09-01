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

const NIGHT = "#070c14";
const GLACIER = "#3a7cb8";
const FROST = "#f8fbff";
const ICE = "#cbdff2";

export default async function OpengraphImage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: NIGHT,
        padding: 72,
        // No font is bundled: @vercel/og falls back to its built-in sans-serif
        // and fetches a Noto Sans KR subset from Google Fonts for the Hangul card
        // while this route prerenders.
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div style={{ width: 24, height: 24, borderRadius: 6, background: GLACIER }} />
        <div style={{ fontSize: 40, fontWeight: 700, color: FROST }}>{brandVocabulary[locale].productName}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.15, color: FROST }}>{t.hero.headline}</div>
        <div style={{ display: "flex", width: 180, height: 8, borderRadius: 4, background: GLACIER }} />
        <div style={{ fontSize: 34, color: ICE }}>{brandVocabulary[locale].tagline}</div>
      </div>
    </div>,
    size,
  );
}
