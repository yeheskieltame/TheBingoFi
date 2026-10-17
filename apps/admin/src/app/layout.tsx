import type { Metadata } from "next";

import { EnvBadge } from "@thebingofi/ui";

import { AdminGate } from "@/components/AdminGate";
import { Providers } from "@/components/Providers";

import "./globals.css";

export const metadata: Metadata = {
  title: "TheBingoFi back office",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { readonly children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <Providers>
          <AdminGate>{children}</AdminGate>
        </Providers>
        <EnvBadge />
      </body>
    </html>
  );
}
