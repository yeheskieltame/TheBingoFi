import { giwaSepolia } from "@thebingofi/chain";
import type { Locale } from "@thebingofi/i18n/locale";

import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";
import { contractRows, shortAddress } from "@/lib/contracts";

/** The one place on the page set in a monospaced face: hexadecimal addresses. */
const MONO = "font-[ui-monospace,SFMono-Regular,Menlo,monospace]";

export interface OnChainProps {
  readonly locale: Locale;
}

/**
 * "Web2 gameplay, web3 ownership" (CLAUDE.md's Architecture section): the
 * network facts as three columns, then the four deployed contracts as four
 * hairline-separated rows, each linking out to the GIWA Sepolia explorer.
 *
 * The contract list is a grid, not a `<table>`: a table cannot reflow, and the
 * addresses and their explorer links have to survive a 390 px screen. Every
 * cell names itself for assistive tech, which is why the column header row can
 * be `aria-hidden` decoration rather than a `<th>` association that would be
 * lost the moment it is hidden.
 */
export function OnChain({ locale }: OnChainProps) {
  const t = getDictionary(locale);
  const rows = contractRows();
  const facts = [
    { label: t.onchain.facts.networkLabel, value: t.onchain.facts.networkValue },
    { label: t.onchain.facts.chainIdLabel, value: String(giwaSepolia.id) },
    { label: t.onchain.facts.blockTimeLabel, value: t.onchain.facts.blockTimeValue },
  ];

  return (
    <EditorialSection id="onchain" label={t.nav.onchain} title={t.onchain.title}>
      <p className="max-w-2xl text-base font-light leading-[1.7] text-black/85 md:text-lg">{t.onchain.body}</p>

      <dl className="mt-12 grid gap-8 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt className="microlabel text-[11px] uppercase tracking-[0.25em] text-black/60">{fact.label}</dt>
            <dd className="mt-2 text-lg font-medium">{fact.value}</dd>
          </div>
        ))}
      </dl>

      <h3 id="onchain-contracts" className="microlabel mt-16 text-[11px] uppercase tracking-[0.25em] text-black/60">
        {t.onchain.contractsTitle}
      </h3>
      <div
        aria-hidden
        className="microlabel mt-5 hidden border-b border-black/10 pb-2 text-[11px] uppercase tracking-[0.25em] text-black/60 sm:grid sm:grid-cols-[10rem_1fr_auto] sm:gap-6"
      >
        <span>{t.onchain.contractName}</span>
        <span>{t.onchain.contractAddress}</span>
        <span />
      </div>
      <ul aria-labelledby="onchain-contracts" className="border-t border-black/10 sm:border-t-0">
        {rows.map((row) => (
          <li
            key={row.name}
            className="grid gap-2 border-b border-black/10 py-5 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-6"
          >
            <span className="text-base font-medium">{row.name}</span>
            {/* Truncated at every width, so the column never sets the page's
                width; `title` and the `sr-only` span carry the full value. */}
            <span className={`${MONO} text-sm text-black/75`} title={row.address}>
              <span className="sr-only">{`${t.onchain.contractAddress}: ${row.address}`}</span>
              <span aria-hidden>{shortAddress(row.address)}</span>
            </span>
            <a
              href={row.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${row.name} · ${t.onchain.viewOnExplorer}`}
              className="microlabel group inline-flex items-center gap-3 justify-self-start whitespace-nowrap text-[11px] uppercase tracking-[0.25em] text-black/80 transition-colors duration-300 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
            >
              {t.onchain.viewOnExplorer}
              <span
                aria-hidden
                className="h-px w-8 bg-black/40 transition-all duration-300 group-hover:w-12 group-hover:bg-black"
              />
            </a>
          </li>
        ))}
      </ul>

      <p className="mt-8 text-xs text-black/75">{t.onchain.mainnetNote}</p>
    </EditorialSection>
  );
}
