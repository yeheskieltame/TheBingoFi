import Link from "next/link";
import { brandVocabulary } from "@thebingofi/i18n";

/**
 * A `not-found` boundary renders outside the route params, so it cannot read
 * the locale — it says the same thing in both languages instead, and links to
 * `/` so the proxy re-negotiates. The link is not prefetched: `/` only exists
 * as a proxy redirect, so there is nothing to prefetch.
 */
export default function NotFound() {
  return (
    <main id="content" className="flex-1">
      <h1 lang="en">Page not found</h1>
      <p lang="ko">페이지를 찾을 수 없습니다.</p>
      <Link href="/" prefetch={false}>
        {brandVocabulary.en.productName}
      </Link>
    </main>
  );
}
