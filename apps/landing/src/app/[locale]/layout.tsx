import type { Metadata } from "next";
import { Inter_Tight } from "next/font/google";
import { notFound } from "next/navigation";
import { isLocale, LOCALES } from "@thebingofi/i18n/locale";

import "../globals.css";
import { SiteBar } from "@/components/SiteBar";
import { getDictionary } from "@/i18n";
import { SITE_URL } from "@/lib/env";
import { localePath } from "@/lib/links";
import type { LocaleParams } from "@/lib/routeTypes";
import { localeAlternates, ogLocale } from "@/lib/seo";

// The locale set is closed, so every page is prerendered and an unknown
// prefix 404s instead of being rendered on demand.
export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

/**
 * The page's one family (phase plan, Adaptation 2). Inter Tight stands in for
 * the reference's Helvetica Neue: same grotesque proportions, a real Black at
 * 900 for the wordmark, and self-hosted by `next/font` rather than pulled from
 * a third-party font CDN at runtime. Korean glyphs fall through to the system
 * Hangul face, as they do everywhere else in the product.
 */
const interTight = Inter_Tight({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["300", "400", "500", "900"],
});

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return {
    metadataBase: new URL(SITE_URL),
    title: t.meta.title,
    description: t.meta.description,
    alternates: { canonical: localePath(locale), languages: localeAlternates() },
    openGraph: {
      type: "website",
      siteName: "TheBingoFi",
      url: localePath(locale),
      title: t.meta.title,
      description: t.meta.description,
      locale: ogLocale(locale),
      alternateLocale: LOCALES.filter((other) => other !== locale).map(ogLocale),
    },
    twitter: { card: "summary_large_image", title: t.meta.title, description: t.meta.description },
  };
}

/**
 * The root layout — `[locale]` is the first segment of every route.
 *
 * The `#050a14` night ground is written twice on purpose: as an inline style
 * on `<html>` (the browser paints it before any stylesheet arrives, so there
 * is no light flash) and as a Tailwind utility on `<body>`. Both stay a flat
 * colour — a flash guard has to be cheap, and the whole page's real ground is
 * the fixed sky photo below, which needs a frame to have loaded into before it
 * can paint anything at all.
 */
export default async function LocaleLayout({ children, params }: LocaleParams & { children: React.ReactNode }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} className={`${interTight.variable} h-full antialiased`} style={{ background: "#050a14" }}>
      <body className="min-h-full overflow-x-hidden bg-[#050a14] font-sans text-white" style={{ margin: 0 }}>
        {/* The page's one background, behind every route this layout wraps
            (Phase 7b revision 2): a real Milky Way photo rather than a CSS
            starfield — it already has real stars, so `globals.css` no longer
            draws its own dots. `fixed`, not the hero's old per-section
            `.night-ground` tiles, so one sky reads as one sky the whole
            length of the page instead of restarting at each section boundary.
            `background-size: cover` would work as well; a plain `<img>` is
            used instead so the browser's own image cache — not a CSS
            background-image, which some devtools and extensions treat
            differently — serves it. `background-attachment: fixed` is
            deliberately avoided: it is broken (does not stay put) on iOS
            Safari, so the fixed positioning lives on the wrapping `<div>`
            instead. `-z-10` puts it behind `SiteBar` and every route; nothing
            above it needs its own opaque background unless its own text
            needs the contrast. */}
        <div aria-hidden className="fixed inset-0 -z-10">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed
              full-bleed background painted once per page load; next/image's
              responsive `sizes`/`srcset` machinery buys nothing over a single
              91KB asset already sized for the viewport, and `fill` would add
              a wrapper this file does not otherwise need. */}
          <img src="/night-sky.webp" alt="" aria-hidden className="h-full w-full object-cover" />
        </div>
        <SiteBar locale={locale} />
        {children}
      </body>
    </html>
  );
}
