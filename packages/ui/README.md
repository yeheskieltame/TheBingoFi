# @thebingofi/ui

Shared visual foundation for `apps/web` and `apps/landing`. The UI team owns this package.

- `styles/theme.css` — Tailwind v4 `@theme` tokens (`night`, `frost`, `snow`, `ice`, `glacier*`, font variables) and global cursor rules. Import after `tailwindcss` in an app's `globals.css`, and add `@source "<relative path to>/packages/ui/src";` so Tailwind sees classes used here.
- `assets/` — logo, backgrounds, mode-card art, 512px WebP skill art. Import as static images: `import art from "@thebingofi/ui/assets/skills/wild-daub.webp"`.
- `Logo`, `SkillArt` — presentational primitives built on `next/image`. No data fetching, no wallet, no socket.

Fonts are loaded per app with `next/font` (the tokens only reference `--font-baloo`, `--font-nunito`, `--font-geist-mono`). The 768px PNG masters used by NFT metadata stay in `apps/web/public/assets/skills`.
