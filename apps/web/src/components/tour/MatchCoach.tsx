"use client";

import Link from "next/link";
import { useState } from "react";

import { useLocale } from "@thebingofi/i18n/react";

import GiltButton from "@/components/ornament/GiltButton";
import CoachBubble from "@/components/tour/CoachBubble";
import { strings } from "@/i18n";
import { coachTip, type CoachInput, type CoachTipId } from "@/lib/tour";

/** What each tip points at on the match page (`data-tour` values). */
const TIP_TARGETS: Partial<Record<CoachTipId, string>> = {
  draft: "draft-board",
  lock: "lock-board",
  firstCall: "match-board",
  strategy: "match-board",
};

/**
 * The coach for the tour's first match (/play/match?tutorial=1): one tip per
 * moment of the match - arrange, lock, call, watch the bot, make lines - and
 * the result at the end. Tips move on by themselves as the player plays; a
 * tip that stops applying is remembered as seen, so nothing repeats.
 */
export default function MatchCoach(props: CoachInput) {
  const locale = useLocale();
  const t = strings[locale].coach;
  const [seen, setSeen] = useState<ReadonlySet<CoachTipId>>(new Set());
  const [off, setOff] = useState(false);
  const [lastTip, setLastTip] = useState<CoachTipId | null>(null);

  const tip = off ? null : coachTip(props, seen, lastTip);
  // Adjusting state during render (React's documented pattern): the tip that
  // just went away counts as seen.
  if (tip !== lastTip) {
    if (lastTip && !seen.has(lastTip)) setSeen(new Set(seen).add(lastTip));
    setLastTip(tip);
  }

  if (!tip) return null;
  const copy = t.tips[tip];
  const markSeen = () => setSeen(new Set(seen).add(tip));
  const finished = tip === "won" || tip === "lost";

  return (
    <CoachBubble
      key={tip}
      target={TIP_TARGETS[tip]}
      title={copy.title}
      body={copy.body}
      closeLabel={t.skip}
      onClose={() => setOff(true)}
      // Never over the controls under the board (Lock Board's tip goes under the button,
      // over the player list), nor over the result's Play again.
      preferSide={tip !== "lock"}
      edge={finished ? "top" : "bottom"}
    >
      {finished ? (
        <>
          <Link
            href="/"
            className="rounded-full px-3 py-1.5 font-display text-sm font-bold text-cream-muted transition-colors hover:text-cream"
          >
            {t.home}
          </Link>
          <GiltButton as={Link} href="/play">
            {t.playAgain}
          </GiltButton>
        </>
      ) : (
        // The call/lock tips finish themselves when the player acts; the rest wait for a tap.
        tip !== "firstCall" &&
        tip !== "lock" && (
          <GiltButton type="button" onClick={markSeen}>
            {t.gotIt}
          </GiltButton>
        )
      )}
    </CoachBubble>
  );
}
