import type { Metadata } from "next";
// Fonts are bundled (src/fonts, OFL) so builds never depend on reaching Google Fonts.
import localFont from "next/font/local";
import "./globals.css";

import { LOCALE_STORAGE_KEY, LOCALES } from "@thebingofi/i18n";
import { EnvBadge } from "@thebingofi/ui";

import GameShell from "@/components/shell/GameShell";
import Providers from "@/components/Providers";
import { OPENING_SEEN_KEY } from "@/lib/openingFilm";

/** Display: rounded & chunky, casual-game feel - headings, buttons, nav, chips (utility `font-display`). */
const baloo = localFont({
  src: "../fonts/baloo-2-latin-wght.woff2",
  variable: "--font-baloo",
  weight: "400 800",
});

/** Body: also rounded (not a neutral grotesk) so small text still shares a family feel with the display font. */
const nunito = localFont({
  src: "../fonts/nunito-latin-wght.woff2",
  variable: "--font-nunito",
  weight: "200 1000",
});

/**
 * Regal display (spec 2026-09-04 §3, utility `font-regal`): the gold ornament
 * layer's serif, used for DISPLAY MOMENTS ONLY - greeting/hero lines,
 * PageHeader titles, GiltButton labels, celebrated numerals. 400 for the
 * tracked caps, 700 for the heavier hero lines; latin only, because Cinzel
 * ships no Hangul - Korean falls through to the platform serif named in the
 * `--font-regal` stack (packages/ui/styles/theme.css).
 */
const cinzel = localFont({
  src: "../fonts/cinzel-latin-wght.woff2",
  variable: "--font-cinzel",
  weight: "400 900",
});

/** Mono is kept for what genuinely must be monospace: room codes, wallet addresses. */
const lilita = localFont({
  src: "../fonts/lilita-one-latin.woff2",
  variable: "--font-lilita",
  weight: "400",
});

const geistMono = localFont({
  src: "../fonts/geist-mono-latin-wght.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});

/**
 * Runs before first paint: once the opening film has played this session (or
 * the session began inside a live match, e.g. an invite link), mark <html> so
 * globals.css keeps `.opening-film` hidden - no flash on later loads.
 */
const OPENING_SCRIPT = `try{var k="${OPENING_SEEN_KEY}",s=sessionStorage;if(location.pathname.indexOf("/play/match")===0)s.setItem(k,"1");if(s.getItem(k))document.documentElement.dataset.openingSeen=""}catch(e){}`;

/**
 * Also before first paint: <html lang> follows the stored locale rather than
 * staying "en" until the player toggles it (screen readers and translate
 * prompts read it). The i18n store keeps it in sync after hydration.
 */
const LOCALE_SCRIPT = `try{var l=localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)}),h=document.documentElement;if(${JSON.stringify(LOCALES)}.indexOf(l)>=0){h.lang=l;if(l!=="en"){h.dataset.localePending="";setTimeout(function(){delete h.dataset.localePending},3000)}}}catch(e){}`;

const DESCRIPTION = "Strategic multiplayer bingo. Web2 gameplay, web3 ownership.";

/** The generic Daily card (app/og/daily, no challenge) is every page's link preview unless a page sets its own. */
export const metadata: Metadata = {
  title: "TheBingoFi",
  description: DESCRIPTION,
  openGraph: {
    title: "TheBingoFi",
    description: DESCRIPTION,
    images: [{ url: "/og/daily", width: 1200, height: 630 }],
  },
  twitter: { card: "summary_large_image", title: "TheBingoFi", description: DESCRIPTION, images: ["/og/daily"] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      // The head scripts below may add data-opening-seen and change lang before hydration.
      suppressHydrationWarning
      className={`${nunito.variable} ${geistMono.variable} ${baloo.variable} ${cinzel.variable} ${lilita.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: OPENING_SCRIPT + LOCALE_SCRIPT }} />
      </head>
      {/* The launcher canvas is FLAT (spec 2026-09-04 §1): night-blue hall, no
          photography. The background art moved into GameShell's immersive
          branch, so it now paints on the live match and nowhere else. */}
      <body className="flex min-h-full flex-col overflow-x-clip bg-hall font-sans text-cream">
        <Providers>
          {/* GameShell is the single owner of app chrome (sidebar / tab bar /
              PlayerChip) AND of the content container's width and padding -
              including rendering nothing but `children` inside a live match. */}
          <GameShell>{children}</GameShell>
        </Providers>
        <EnvBadge />
      </body>
    </html>
  );
}
