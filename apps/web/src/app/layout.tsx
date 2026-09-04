import type { Metadata } from "next";
import { Baloo_2, Cinzel, Geist_Mono, Nunito } from "next/font/google";
import "./globals.css";

import GameShell from "@/components/shell/GameShell";
import Providers from "@/components/Providers";

/** Display: rounded & chunky, casual-game feel - headings, buttons, nav, chips (utility `font-display`). */
const baloo = Baloo_2({
  variable: "--font-baloo",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

/** Body: also rounded (not a neutral grotesk) so small text still shares a family feel with the display font. */
const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

/**
 * Regal display (spec 2026-09-04 §3, utility `font-regal`): the gold ornament
 * layer's serif, used for DISPLAY MOMENTS ONLY - greeting/hero lines,
 * PageHeader titles, GiltButton labels, celebrated numerals. 400 for the
 * tracked caps, 700 for the heavier hero lines; latin only, because Cinzel
 * ships no Hangul - Korean falls through to the platform serif named in the
 * `--font-regal` stack (packages/ui/styles/theme.css).
 */
const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
  weight: ["400", "700"],
});

/** Mono is kept for what genuinely must be monospace: room codes, wallet addresses. */
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TheBingoFi",
  description: "Strategic multiplayer bingo. Web2 gameplay, web3 ownership.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${nunito.variable} ${geistMono.variable} ${baloo.variable} ${cinzel.variable} h-full antialiased`}
    >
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
      </body>
    </html>
  );
}
