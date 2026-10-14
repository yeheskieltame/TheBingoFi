"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { LuCompass } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import GiltButton from "@/components/ornament/GiltButton";
import { useSession } from "@/components/SessionProvider";
import CoachBubble from "@/components/tour/CoachBubble";
import { useProgression } from "@/hooks/useProgression";
import { strings } from "@/i18n";
import {
  parseTourState,
  serializeTourState,
  shouldAutoStart,
  TOUR_EVENT,
  TOUR_STEPS,
  TOUR_STORAGE_KEY,
  TUTORIAL_MATCH_HREF,
  type TourState,
} from "@/lib/tour";

/** Server render / before hydration: the tour is unknown, so nothing shows. */
const UNKNOWN = "unknown";

function readRawTourState(): string | null {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY);
  } catch {
    return "done"; // Storage blocked: never trap a player in a tour that can't remember its place.
  }
}

function subscribeTourState(onChange: () => void): () => void {
  window.addEventListener(TOUR_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(TOUR_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Persists the tour's place and tells this tab's TourGuide (Learn's "Take the tour" button uses this too). */
export function saveTourState(state: TourState): void {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, serializeTourState(state));
  } catch {
    // Storage blocked: the tour simply won't resume after a reload.
  }
  window.dispatchEvent(new Event(TOUR_EVENT));
}

/** True once the opening film is over (or was skipped/seen) - see components/OpeningFilm.tsx. */
function openingDone(): boolean {
  return document.documentElement.dataset.openingSeen !== undefined;
}

/**
 * The new-player tour across the launcher, mounted once in GameShell. A
 * player who has never finished a match is taken to Learn on their first
 * visit and walked through every page, ending on Play with their first
 * coached match (TUTORIAL_MATCH_HREF; components/tour/MatchCoach.tsx takes
 * over there). Skippable at every step, and replayable from Learn.
 */
export default function TourGuide() {
  const locale = useLocale();
  const t = strings[locale].tour;
  const pathname = usePathname();
  const router = useRouter();
  const { progression } = useProgression();
  const { nickname } = useSession();
  const raw = useSyncExternalStore(subscribeTourState, readRawTourState, () => UNKNOWN);
  const state: TourState | null | undefined = raw === UNKNOWN ? undefined : parseTourState(raw);

  const matchesPlayed = progression?.matchesPlayed;

  // First visit: start once the opening film has finished.
  useEffect(() => {
    if (raw === UNKNOWN || parseTourState(raw) !== null) return;
    if (matchesPlayed !== undefined && matchesPlayed > 0) {
      saveTourState({ status: "done" }); // They already know the game.
      return;
    }
    if (!shouldAutoStart(null, matchesPlayed, pathname, window.location.search)) return;
    const timer = setInterval(() => {
      if (!openingDone()) return;
      clearInterval(timer);
      saveTourState({ status: "active", step: 0 });
      router.push(TOUR_STEPS[0]!.path);
    }, 400);
    return () => clearInterval(timer);
  }, [raw, matchesPlayed, pathname, router]);

  const goTo = useCallback(
    (step: number) => {
      const next = TOUR_STEPS[step];
      if (!next) return;
      saveTourState({ status: "active", step });
      if (next.path !== pathname) router.push(next.path);
    },
    [pathname, router],
  );

  if (!state || state.status !== "active") return null;
  const index = state.step;
  const step = TOUR_STEPS[index]!;
  const finish = () => saveTourState({ status: "done" });

  // Wandered off mid-tour: a small way back rather than yanking them around.
  if (step.path !== pathname) {
    return (
      <button
        type="button"
        onClick={() => router.push(step.path)}
        className="fixed bottom-24 left-4 z-[60] inline-flex items-center gap-2 rounded-full border border-gold/40 bg-hall-deep/95 px-4 py-2 font-display text-sm font-bold text-gold-bright shadow-xl lg:bottom-6 lg:left-24"
      >
        <LuCompass aria-hidden className="size-4" />
        {t.resume}
      </button>
    );
  }

  const copy = t.steps[step.id];
  const isLast = index === TOUR_STEPS.length - 1;
  const needsName = isLast && !nickname;

  return (
    <CoachBubble
      key={step.id}
      target={step.target}
      title={copy.title}
      body={needsName ? t.needName : copy.body}
      progress={t.progress.replace("{n}", String(index + 1)).replace("{total}", String(TOUR_STEPS.length))}
      closeLabel={t.skip}
      onClose={finish}
      dim={!isLast}
    >
      {index > 0 && (
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          className="rounded-full px-3 py-1.5 font-display text-sm font-bold text-cream-muted transition-colors hover:text-cream"
        >
          {t.back}
        </button>
      )}
      {isLast ? (
        <>
          <button
            type="button"
            onClick={finish}
            className="rounded-full px-3 py-1.5 font-display text-sm font-bold text-cream-muted transition-colors hover:text-cream"
          >
            {t.later}
          </button>
          <GiltButton
            type="button"
            disabled={needsName}
            onClick={() => {
              finish();
              router.push(TUTORIAL_MATCH_HREF);
            }}
            className="disabled:opacity-40"
          >
            {t.start}
          </GiltButton>
        </>
      ) : (
        <GiltButton type="button" onClick={() => goTo(index + 1)}>
          {t.next}
        </GiltButton>
      )}
    </CoachBubble>
  );
}
