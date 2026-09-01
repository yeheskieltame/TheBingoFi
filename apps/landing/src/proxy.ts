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
  response.cookies.set(LOCALE_COOKIE, route.locale, { path: "/", maxAge: ONE_YEAR_SECONDS, sameSite: "lax" });
  return response;
}

export const config = {
  // Skip Next internals, API routes, files with an extension (robots.txt,
  // sitemap.xml, static assets) and the old app paths — those are handled by
  // next.config.ts redirects, which run before the proxy.
  matcher: ["/((?!_next|api|play|daily|quests|market|plaza|profile|.*\\..*).*)"],
};
