# @thebingofi/landing

Editorial marketing site → `thebingofi.xyz`. Locale from the URL (`/en`, `/ko`); Server Components own the
content; two client islands live in `src/components/motion/` (bar + curtain menu, pinned scrubbed hero).

| Env | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | game app origin (prod `https://app.thebingofi.xyz`) |
| `NEXT_PUBLIC_SITE_URL` | this site's origin (prod `https://www.thebingofi.xyz`: the apex 308-redirects there, so canonical and sitemap URLs must use `www`) |

Both are required for a production build (`next.config.ts`); `next dev` falls back to localhost.

```bash
pnpm --filter @thebingofi/landing dev        # :3002
pnpm --filter @thebingofi/landing test       # unit
pnpm --filter @thebingofi/landing test:e2e   # Playwright, against a build
```
