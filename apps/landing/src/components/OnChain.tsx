import Image from "next/image";
import { giwaSepolia } from "@thebingofi/chain";
import type { Locale } from "@thebingofi/i18n/locale";
import { SKILL_ART } from "@thebingofi/ui";
import vsBot from "@thebingofi/ui/assets/cards/vs-bot.webp";
import vsPlayer from "@thebingofi/ui/assets/cards/vs-player.webp";

import panorama from "@/assets/community-panorama.webp";
import onchainBlocks from "@/assets/onchain-blocks.webp";
import { ContractShowcase } from "@/components/ContractShowcase";
import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";
import { contractRows, shortAddress } from "@/lib/contracts";

export interface OnChainProps {
  readonly locale: Locale;
}

/**
 * "Web2 gameplay, web3 ownership" (CLAUDE.md's Architecture section): the
 * network facts as three columns, then the four deployed contracts as a picker
 * (`ContractShowcase`) — a pill per contract whose arrow links out to the GIWA
 * Sepolia explorer, beside a band of circles centred on the selected one.
 */
export function OnChain({ locale }: OnChainProps) {
  const t = getDictionary(locale);
  const facts = [
    { label: t.onchain.facts.networkLabel, value: t.onchain.facts.networkValue },
    { label: t.onchain.facts.chainIdLabel, value: String(giwaSepolia.id) },
    { label: t.onchain.facts.blockTimeLabel, value: t.onchain.facts.blockTimeValue },
  ];
  const contracts = contractRows().map((row) => ({
    name: row.name,
    role: t.onchain.roles[row.name],
    address: row.address,
    shortAddress: shortAddress(row.address),
    explorerUrl: row.explorerUrl,
  }));
  const art = [
    SKILL_ART.WILD_DAUB,
    vsPlayer,
    SKILL_ART.DOUBLE_CALL,
    SKILL_ART.GHOST_CALL,
    SKILL_ART.CELL_SWAP,
    SKILL_ART.NULLIFY,
    vsBot,
    panorama,
  ].filter((image) => image !== undefined);

  return (
    <EditorialSection id="onchain" title={t.onchain.title} className="z-20 !bg-transparent pt-16 md:pt-[68px]">
      {/* The chain divider's ice cube, multiplied: blocks stacked into a
          ledger, the pink creature on top with a gold key — ownership, said
          without words. Fills the empty top-right beside the heading; hidden
          below lg, where the heading takes the full width. */}
      <Image
        src={onchainBlocks}
        alt=""
        aria-hidden
        sizes="22vw"
        className="pointer-events-none absolute right-0 top-12 hidden h-auto w-[22vw] max-w-[380px] select-none lg:block"
      />
      <p className="max-w-2xl text-base font-light leading-[1.7] text-black/85 md:text-lg">{t.onchain.body}</p>

      <dl className="mt-12 grid gap-8 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt className="microlabel text-[11px] uppercase tracking-[0.25em] text-black/60">{fact.label}</dt>
            <dd className="mt-2 text-lg font-medium">{fact.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-16">
        <ContractShowcase
          contracts={contracts}
          art={art}
          title={t.onchain.contractsTitle}
          network={giwaSepolia.name}
          addressLabel={t.onchain.contractAddress}
          viewOnExplorer={t.onchain.viewOnExplorer}
          previous={t.onchain.previous}
          next={t.onchain.next}
        />
      </div>

      <p className="mt-12 text-xs text-black/75">{t.onchain.mainnetNote}</p>
    </EditorialSection>
  );
}
