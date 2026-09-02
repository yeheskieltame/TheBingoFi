import Link from "next/link";
import { brandVocabulary } from "@thebingofi/i18n";

/**
 * A `not-found` boundary renders outside the route params, so it cannot read
 * the locale — it says the same thing in both languages instead, and links to
 * `/` so the proxy re-negotiates. The link is not prefetched: `/` only exists
 * as a proxy redirect, so there is nothing to prefetch.
 *
 * Styled in the page's editorial grammar (the Phase 7 landing plan's design
 * system, night-repainted in Phase 7b) rather than left to inherit `<body>`'s
 * white — the body text colour is meant for the hero's dark surfaces, and
 * this page renders inside `LocaleLayout`, so its fixed night-sky photo is
 * one of them too (Phase 7b revision 2 — no `.night-ground` tile of its own
 * any more; that class is gone).
 */
export default function NotFound() {
  return (
    <main
      id="content"
      className="min-h-screen text-[#e9e4d6] flex flex-col justify-center px-6 md:px-12 lg:px-16 pt-24 pb-16"
    >
      <h1
        lang="en"
        className="text-[9vw] md:text-[5vw] font-black uppercase leading-[0.9] tracking-[-0.03em] text-[#e9e4d6] max-w-5xl"
      >
        Page not found
      </h1>
      <p lang="ko" className="mt-6 text-sm md:text-base leading-[1.7] text-[#e9e4d6]/75 font-light max-w-md">
        페이지를 찾을 수 없습니다.
      </p>
      <Link
        href="/"
        prefetch={false}
        className="group mt-10 inline-flex items-center gap-3 text-[#e9e4d6]/80 hover:text-[#e9e4d6] transition-colors duration-300"
      >
        <span className="text-sm font-light tracking-wide">{brandVocabulary.en.productName}</span>
        <span
          aria-hidden
          className="w-8 h-px bg-[#e9e4d6]/40 group-hover:w-12 group-hover:bg-[#e9e4d6] transition-all duration-300"
        />
      </Link>
    </main>
  );
}
