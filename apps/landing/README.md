# @thebingofi/landing

Marketing site for thebingofi.xyz — Next.js 16, path-based en/ko.

```bash
pnpm --filter @thebingofi/landing dev
```

Requires `NEXT_PUBLIC_APP_URL` (the game app's origin) and `NEXT_PUBLIC_SITE_URL` (this site's own
origin) — see `.env.example`. Production builds fail fast if either is unset; `next dev` falls back
to `http://localhost:3000` and `http://localhost:3002`.

## End-to-end tests

The Playwright smoke suite runs against the production build (the proxy and redirects need a real
server, not `next dev`). Build first, then run the suite:

```bash
pnpm --filter @thebingofi/landing build
pnpm --filter @thebingofi/landing test:e2e
```

It is chromium-only and not part of `pnpm test` — it needs a build and a browser, so it runs as its
own `landing-e2e` job in CI.
