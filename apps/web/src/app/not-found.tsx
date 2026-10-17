"use client";

import Link from "next/link";
import { useLocale } from "@thebingofi/i18n/react";

import GiltButton from "@/components/ornament/GiltButton";
import { strings } from "@/i18n";

/** The app's 404, in the player's language, with a way home - instead of Next's English-only default. */
export default function NotFound() {
  const t = strings[useLocale()];
  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <script dangerouslySetInnerHTML={{ __html: 'document.documentElement.dataset.openingSeen=""' }} />
      <p className="font-regal text-5xl font-bold text-gilt">404</p>
      <h1 className="font-display text-xl font-bold text-cream">{t.notFound.title}</h1>
      <p className="text-sm text-cream-muted">{t.notFound.body}</p>
      <GiltButton as={Link} href="/">
        {t.common.back}
      </GiltButton>
    </main>
  );
}
