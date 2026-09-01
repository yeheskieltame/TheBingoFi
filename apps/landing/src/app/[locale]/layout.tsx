import type { Metadata } from "next";
import { Baloo_2, Geist_Mono, Nunito } from "next/font/google";
import Image from "next/image";
import { notFound } from "next/navigation";
import { isLocale, LOCALES } from "@thebingofi/i18n/locale";
import bg from "@thebingofi/ui/assets/bg.webp";

import "../globals.css";
import { Snowfield } from "@/components/motion/Snowfield";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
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

const baloo = Baloo_2({ variable: "--font-baloo", subsets: ["latin"], weight: ["500", "600", "700", "800"] });
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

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

/** The root layout — `[locale]` is the first segment of every route. */
export default async function LocaleLayout({ children, params }: LocaleParams & { children: React.ReactNode }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} className={`${nunito.variable} ${geistMono.variable} ${baloo.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col overflow-x-clip bg-night font-sans text-slate-100">
        <div aria-hidden className="fixed inset-0 -z-10">
          <Image src={bg} alt="" fill priority sizes="100vw" className="object-cover object-top" />
          <div className="absolute inset-0 bg-gradient-to-b from-night/45 via-night/80 to-night" />
        </div>
        {/* Mounted after the backdrop and at the same depth, so the snow drifts
            over the photograph and under every section. It renders nothing at
            all on the server or under `prefers-reduced-motion: reduce`. */}
        <Snowfield />
        <SiteHeader locale={locale} />
        {children}
        <SiteFooter locale={locale} />
        {/* Film grain over everything, the header included. Pure CSS, no
            request, and removed under `prefers-reduced-motion: reduce`. */}
        <div aria-hidden className="grain" />
      </body>
    </html>
  );
}
