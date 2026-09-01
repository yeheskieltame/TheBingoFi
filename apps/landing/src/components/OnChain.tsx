import { giwaSepolia } from "@thebingofi/chain";
import type { Locale } from "@thebingofi/i18n/locale";

import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";
import { contractRows } from "@/lib/contracts";

export interface OnChainProps {
  readonly locale: Locale;
}

/**
 * "Web2 gameplay, web3 ownership" (CLAUDE.md's Arsitektur section): network
 * facts plus the four deployed contracts, each linking out to the GIWA
 * Sepolia explorer.
 */
export function OnChain({ locale }: OnChainProps) {
  const t = getDictionary(locale);
  const rows = contractRows();

  return (
    <Section id="onchain" title={t.onchain.title}>
      <p className="max-w-3xl text-ice/70">{t.onchain.body}</p>

      <dl className="mt-8 grid gap-6 sm:grid-cols-3">
        <div>
          <dt className="text-sm text-ice/60">{t.onchain.facts.networkLabel}</dt>
          <dd className="mt-1 font-display text-base font-bold text-frost">{t.onchain.facts.networkValue}</dd>
        </div>
        <div>
          <dt className="text-sm text-ice/60">{t.onchain.facts.chainIdLabel}</dt>
          <dd className="mt-1 font-display text-base font-bold text-frost">{String(giwaSepolia.id)}</dd>
        </div>
        <div>
          <dt className="text-sm text-ice/60">{t.onchain.facts.blockTimeLabel}</dt>
          <dd className="mt-1 font-display text-base font-bold text-frost">{t.onchain.facts.blockTimeValue}</dd>
        </div>
      </dl>

      <h3 className="mt-12 font-display text-lg font-bold text-frost">{t.onchain.contractsTitle}</h3>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
          <caption className="sr-only">{t.onchain.contractsTitle}</caption>
          <thead>
            <tr className="border-b border-white/10 text-ice/60">
              <th scope="col" className="py-2 pr-4 font-display font-semibold">
                {t.onchain.contractName}
              </th>
              <th scope="col" className="py-2 pr-4 font-display font-semibold">
                {t.onchain.contractAddress}
              </th>
              <th scope="col" className="py-2 font-display font-semibold">
                <span className="sr-only">{t.onchain.viewOnExplorer}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className="border-b border-white/5">
                <td className="py-3 pr-4 text-frost">{row.name}</td>
                <td className="py-3 pr-4 font-mono text-ice/80">{row.address}</td>
                <td className="py-3">
                  <a
                    href={row.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${row.name} · ${t.onchain.viewOnExplorer}`}
                    className="text-glacier transition-colors hover:text-frost"
                  >
                    {t.onchain.viewOnExplorer}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-6 text-sm text-ice/60">{t.onchain.mainnetNote}</p>
    </Section>
  );
}
