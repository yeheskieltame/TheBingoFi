import { giwaSepolia } from "@thebingofi/chain";
import type { Locale } from "@thebingofi/i18n/locale";

import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";
import { contractRows, shortAddress } from "@/lib/contracts";

export interface OnChainProps {
  readonly locale: Locale;
}

/**
 * "Web2 gameplay, web3 ownership" (CLAUDE.md's Architecture section): network
 * facts plus the four deployed contracts, each linking out to the GIWA
 * Sepolia explorer. One glass panel holds the whole thing — this section is
 * the page's reference table, so it stays a single quiet surface with no
 * hover state of its own.
 *
 * The contract list is one responsive grid rather than a `<table>`: three
 * columns from `sm` up, stacked below it, so a phone reads the addresses and
 * reaches the explorer links instead of losing both off the right edge.
 */
export function OnChain({ locale }: OnChainProps) {
  const t = getDictionary(locale);
  const rows = contractRows();

  return (
    <Section id="onchain" title={t.onchain.title}>
      <div className="glass p-6 sm:p-8">
        <p className="max-w-3xl text-ice/80">{t.onchain.body}</p>

        <dl className="mt-8 grid gap-6 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-ice/70">{t.onchain.facts.networkLabel}</dt>
            <dd className="mt-1 font-display text-base font-bold text-frost">{t.onchain.facts.networkValue}</dd>
          </div>
          <div>
            <dt className="text-sm text-ice/70">{t.onchain.facts.chainIdLabel}</dt>
            <dd className="mt-1 font-display text-base font-bold text-frost">{String(giwaSepolia.id)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ice/70">{t.onchain.facts.blockTimeLabel}</dt>
            <dd className="mt-1 font-display text-base font-bold text-frost">{t.onchain.facts.blockTimeValue}</dd>
          </div>
        </dl>

        <h3 id="onchain-contracts" className="mt-12 font-display text-lg font-bold text-frost">
          {t.onchain.contractsTitle}
        </h3>
        {/*
         * One list, not a table plus a phone copy of it: a `<table>` cannot
         * reflow, and the old one clipped the addresses and pushed all four
         * explorer links off a 390px screen. Each row is a grid that is three
         * columns from `sm` up - so a wide screen still reads as a table,
         * under the visual header row - and stacks below it. Every cell names
         * itself for assistive tech, which is why that header row can sit
         * outside the list as `aria-hidden` decoration rather than as a `<th>`
         * association that would be lost the moment it is hidden.
         */}
        <div
          aria-hidden
          className="mt-4 hidden border-b border-white/10 pb-2 font-display text-sm font-semibold text-ice/70 sm:grid sm:grid-cols-[10rem_1fr_auto] sm:gap-4"
        >
          <span>{t.onchain.contractName}</span>
          <span>{t.onchain.contractAddress}</span>
          <span />
        </div>
        <ul aria-labelledby="onchain-contracts" className="text-sm">
          {rows.map((row) => (
            <li
              key={row.name}
              className="grid gap-1 border-b border-white/5 py-3 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-4"
            >
              <span className="font-display font-semibold text-frost">{row.name}</span>
              {/* Truncated at every width, so the column never sets the page's
                  width; `title` and the `sr-only` span carry the full value. */}
              <span className="font-mono text-ice/80" title={row.address}>
                <span className="sr-only">{`${t.onchain.contractAddress}: ${row.address}`}</span>
                <span aria-hidden>{shortAddress(row.address)}</span>
              </span>
              <a
                href={row.explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${row.name} · ${t.onchain.viewOnExplorer}`}
                className="justify-self-start whitespace-nowrap font-semibold text-ice underline decoration-white/25 underline-offset-4 transition-colors hover:text-frost hover:decoration-frost/60"
              >
                {t.onchain.viewOnExplorer}
              </a>
            </li>
          ))}
        </ul>

        <p className="mt-6 text-sm text-ice/70">{t.onchain.mainnetNote}</p>
      </div>
    </Section>
  );
}
