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
 * The `#050a14` night ground is written three times on purpose: as an inline
 * style on `<html>` (the browser paints it before any stylesheet arrives, so
 * there is no light flash), as a Tailwind utility on `<body>`, and once more
 * in `globals.css`. All three stay a flat colour rather than the textured
 * `.night-ground` treatment (see `globals.css`) — a flash guard has to be
 * cheap, and the ground is covered within a frame by the hero, a section or
 * the footer, each of which paints its own starfield. `style={{ margin: 0 }}`
 * on the body is the same guard for the user-agent margin.
 */
export default async function LocaleLayout({ children, params }: LocaleParams & { children: React.ReactNode }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} className={`${interTight.variable} h-full antialiased`} style={{ background: "#050a14" }}>
      <body className="min-h-full overflow-x-hidden bg-[#050a14] font-sans text-white" style={{ margin: 0 }}>
        <SiteBar locale={locale} />
        {children}
      </body>
    </html>
  );
}
