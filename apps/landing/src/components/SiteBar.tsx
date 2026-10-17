import { LOCALES, type Locale } from "@thebingofi/i18n/locale";

import { Navbar } from "@/components/motion/Navbar";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { localePath } from "@/lib/links";

export interface SiteBarProps {
  readonly locale: Locale;
}

/** The curtain menu's five links, in order, paired with their `t.nav` key. */
const MENU_LINKS = [
  { id: "how-to-play", key: "howToPlay" },
  { id: "modes", key: "modes" },
  { id: "skills", key: "skills" },
  { id: "social", key: "social" },
  { id: "onchain", key: "onchain" },
] as const;

/**
 * The bar's server shell: it resolves every string and every href, and hands
 * `Navbar` — the page's one interactive island — a finished set of props. The
 * dictionary therefore never crosses into the client bundle.
 *
 * The locale pair is printed as its bare code (`EN` / `KO`) because the bar is
 * 10 px tracked capitals and a language's own name does not fit beside the
 * Launch App link on a 390 px screen; the full name rides along behind the code
 * in the link's accessible name ("KO · 한국어"), so a screen reader still hears
 * which language it leads to and the visible text stays inside the name.
 */
export function SiteBar({ locale }: SiteBarProps) {
  const t = getDictionary(locale);

  return (
    <Navbar
      labels={{
        brand: t.bar.brand,
        season: t.bar.season,
        year: t.bar.year,
        line1: t.bar.line1,
        line2: t.bar.line2,
        launch: t.bar.launch,
        menuOpen: t.bar.menuOpen,
        menuClose: t.bar.menuClose,
        networkLabel: t.menu.networkLabel,
        networkValue: t.menu.networkValue,
        playLabel: t.menu.playLabel,
        playValue: t.menu.playValue,
        copyright: t.menu.copyright,
        followLabel: t.menu.followLabel,
        followX: t.menu.followX,
        nav: t.nav.primaryLabel,
      }}
      links={MENU_LINKS.map(({ id, key }) => ({ href: `#${id}`, label: t.nav[key] }))}
      locales={LOCALES.map((code) => ({
        code,
        href: localePath(code),
        label: t.nav.languageNames[code],
        current: code === locale,
      }))}
      appUrl={APP_URL}
    />
  );
}
