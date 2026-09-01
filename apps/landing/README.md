# @thebingofi/landing

Marketing site for thebingofi.xyz — Next.js 16, path-based en/ko.

```bash
pnpm --filter @thebingofi/landing dev
```

Requires `NEXT_PUBLIC_APP_URL` (the game app's origin) and `NEXT_PUBLIC_SITE_URL` (this site's own
origin) — see `.env.example`. Production builds fail fast if either is unset; `next dev` falls back
to `http://localhost:3000` and `http://localhost:3002`.
