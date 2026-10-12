"use client";

import { useEffect, useState } from "react";
import { LuShare2, LuUserPlus } from "react-icons/lu";
import type { ReferralView } from "@thebingofi/protocol";

import GiltButton from "@/components/ornament/GiltButton";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { getReferralMe } from "@/lib/api";
import { referralLink } from "@/lib/referral";
import { activeSessionToken } from "@/lib/sessionToken";

/** The player's invite link and how many friends it brought (GET /referral/me). Re-reads when the account changes. */
export default function InviteFriends({ accountId }: { readonly accountId: string | null }) {
  const t = strings[useLocale()].quests.invite;
  const [view, setView] = useState<ReferralView | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = await activeSessionToken();
      if (!token || cancelled) return;
      const res = await getReferralMe(token);
      if (!cancelled && res.ok) setView(res.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const link = view ? referralLink(window.location.origin, view.code) : null;

  function copy() {
    if (!link) return;
    navigator.clipboard
      .writeText(link)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  }

  function share() {
    if (!link) return;
    if (navigator.share) {
      navigator.share({ text: t.shareText, url: link }).catch(() => undefined);
    } else {
      const intent = `https://x.com/intent/post?text=${encodeURIComponent(`${t.shareText} ${link}`)}`;
      window.open(intent, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <section className="game-card rise-in mt-5 space-y-4 p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-[#c084fc] to-[#6b21a8] ring-1 ring-white/15"
        >
          <LuUserPlus className="size-5 text-white" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-cream">{t.title}</h2>
          {view && (
            <p className="font-game text-xs text-gold-bright">
              {t.joined.replace("{n}", String(view.joined))} · {t.qualified.replace("{n}", String(view.qualified))}
            </p>
          )}
        </div>
      </div>
      <p className="text-sm leading-relaxed text-cream-muted">{t.body}</p>
      {link ? (
        <div className="space-y-3">
          <p className="truncate rounded-full bg-hall-deep px-4 py-2.5 font-mono text-xs text-cream" title={link}>
            {link}
          </p>
          <div className="flex gap-2">
            <GiltButton type="button" onClick={copy} className="flex-1">
              {copied ? t.copied : t.copy}
            </GiltButton>
            <button
              type="button"
              onClick={share}
              className="flex items-center gap-2 rounded-full border border-gold/40 px-5 font-display text-sm font-bold text-gold-bright transition-colors hover:border-gold hover:bg-gold/10"
            >
              <LuShare2 aria-hidden className="size-4" />
              {t.share}
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-cream-muted">{t.needAccount}</p>
      )}
    </section>
  );
}
