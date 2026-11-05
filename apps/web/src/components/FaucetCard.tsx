"use client";

import { useEffect, useState } from "react";
import { LuExternalLink } from "react-icons/lu";
import { formatEther } from "viem";
import type { FaucetView } from "@thebingofi/protocol";

import GiltButton from "@/components/ornament/GiltButton";
import { useSession } from "@/components/SessionProvider";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getFaucetMe, postFaucetClaim } from "@/lib/api";
import { explorerTxUrl } from "@/lib/chain";
import { activeSessionToken } from "@/lib/sessionToken";

/** The public GIWA faucet, for when ours is off, resting, or the player wants more. */
const GIWA_FAUCET_URL = "https://faucet.giwa.io";

/**
 * One-click test ETH (server faucet/faucet.ts): the server sends a small drip
 * to the account's linked wallet, so a new player can pay gas and buy a first
 * skill without leaving the game. Keyed by account, so a sign-in starts fresh.
 */
export default function FaucetCard() {
  const { accountId } = useSession();
  return <FaucetPanel key={accountId ?? "guest"} />;
}

function FaucetPanel() {
  const locale = useLocale();
  const t = strings[locale].market.faucet;
  const [view, setView] = useState<FaucetView | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [sentHash, setSentHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped after a claim attempt to re-read the status. */
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = await activeSessionToken();
      if (!token || cancelled) return;
      const res = await getFaucetMe(token);
      if (!cancelled && res.ok) setView(res.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [reads]);

  async function claim(): Promise<void> {
    if (claiming) return;
    setClaiming(true);
    setError(null);
    const token = await activeSessionToken();
    const res = token ? await postFaucetClaim(token) : null;
    if (res?.ok) setSentHash(res.data.txHash);
    else if (res) setError(errorMessage(strings[locale], res.code, res.error));
    setClaiming(false);
    setReads((n) => n + 1);
  }

  if (!view) return null;
  const amount = formatEther(BigInt(view.amountWei));
  const nextClaim = view.nextClaimAt
    ? new Date(view.nextClaimAt).toLocaleString(locale === "ko" ? "ko-KR" : "en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";

  return (
    <section className="space-y-2 rounded-2xl bg-hall-deep px-4 py-3 text-xs">
      <p className="font-display text-sm font-bold text-cream">{t.title}</p>
      <p className="text-cream-muted">{t.body}</p>
      {sentHash ? (
        <p className="text-gold" role="status">
          {t.sent.replace("{amount}", amount)}{" "}
          <a
            href={explorerTxUrl(sentHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-cream underline underline-offset-2"
          >
            {t.viewTx}
            <LuExternalLink aria-hidden className="size-3" />
          </a>
        </p>
      ) : view.status === "ready" ? (
        <GiltButton type="button" onClick={() => void claim()} disabled={claiming}>
          {claiming ? t.claiming : t.claim.replace("{amount}", amount)}
        </GiltButton>
      ) : (
        <p className="text-gold">{t.status[view.status].replace("{time}", nextClaim)}</p>
      )}
      {error && (
        <p className="text-cream" role="alert">
          {error}
        </p>
      )}
      <a
        href={GIWA_FAUCET_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-cream-muted underline underline-offset-2"
      >
        {t.external}
        <LuExternalLink aria-hidden className="size-3" />
      </a>
    </section>
  );
}
