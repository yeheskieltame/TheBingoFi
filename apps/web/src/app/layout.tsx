import type { Metadata } from "next";
import Image from "next/image";
import { Baloo_2, Geist_Mono, Nunito } from "next/font/google";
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
    <html lang="en" className={`${nunito.variable} ${geistMono.variable} ${baloo.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col overflow-x-clip bg-night font-sans text-slate-100">
        {/* Background art for the WHOLE app. Each page used to mount its own,
            and on /market it got trapped: <main> used -translate-x-1/2 for
            full-bleed, and a transformed element becomes the containing block for
            `fixed` children, so the background shrank along with it. In the
            layout (with no transform above it) it always stays viewport-sized. */}
        <div aria-hidden className="fixed inset-0 -z-10">
          <Image
            src="/images/background/bg.webp"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-top"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-night/45 via-night/80 to-night" />
        </div>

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
