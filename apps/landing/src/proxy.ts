import { NextResponse, type NextRequest } from "next/server";

import { LOCALE_COOKIE, resolveLocaleRoute } from "./lib/localeRouting.ts";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Locale gate in front of every page: send an unprefixed request to the
 * visitor's locale, and remember the locale of a prefixed one so the next
 * visit to `/` skips negotiation.
 */
export function proxy(request: NextRequest): NextResponse {
  const route = resolveLocaleRoute(
    request.nextUrl.pathname,
    request.cookies.get(LOCALE_COOKIE)?.value,
    request.headers.get("accept-language"),
  );
  if (route.kind === "redirect") {
    const url = request.nextUrl.clone();
    url.pathname = route.to; // search params survive the clone
    return NextResponse.redirect(url);
  }
  const response = NextResponse.next();
  // A router or browser prefetch is not a visit: the bar links both locales,
  // so viewport prefetch of the *other* locale's page would silently flip the
  // visitor's remembered locale (the source of a long-standing e2e flake).
  const isPrefetch =
    request.headers.get("next-router-prefetch") !== null ||
    (request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "").includes("prefetch");
  // Only write the cookie when it would change: an unchanged Set-Cookie makes
  // every response uncacheable at the CDN for no gain.
  if (!isPrefetch && request.cookies.get(LOCALE_COOKIE)?.value !== route.locale) {
    response.cookies.set(LOCALE_COOKIE, route.locale, { path: "/", maxAge: ONE_YEAR_SECONDS, sameSite: "lax" });
  }
  return response;
}

export const config = {
  // Skip Next internals, API routes, files with an extension (robots.txt,
  // sitemap.xml, static assets) and the old app paths — those are handled by
  // next.config.ts redirects, which run before the proxy. The app paths are
  // anchored to a whole first segment so that a merely similar path
  // (`/playground`) still reaches the proxy and gets a branded 404.
  matcher: ["/((?!(?:_next|api|play|daily|quests|market|learn|plaza|clubhouse|profile)(?:/|$)|.*\\..*).*)"],
};
