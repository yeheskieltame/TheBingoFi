"use client";

import Link from "next/link";
import { LuCompass, LuGraduationCap } from "react-icons/lu";
import { SkillArt, X_URL, XLogo } from "@thebingofi/ui";

import LearnDemo from "@/components/LearnDemo";
import GiltButton from "@/components/ornament/GiltButton";
import { saveTourState } from "@/components/tour/TourGuide";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

const SKILLS = ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"] as const;
const STEPS = ["arrange", "call", "lines", "win"] as const;
const TIPS = ["share", "own", "watch", "secret"] as const;
const MODES = ["quick", "bot", "friends", "daily"] as const;

/** One mini 5×5 grid with the given cells lit - the "12 lines" diagram. */
function LineGrid({ lit, label }: { readonly lit: readonly number[]; readonly label: string }) {
  return (
    <figure className="flex flex-col items-center gap-2">
      <div aria-hidden className="grid size-24 grid-cols-5 gap-0.5 rounded-lg bg-hall-deep p-1 ring-1 ring-gold/25">
        {Array.from({ length: 25 }, (_, i) => (
          <span
            key={i}
            className={`rounded-[3px] ${lit.includes(i) ? "bg-gold-bright shadow-[0_0_6px_rgb(243_205_115/0.6)]" : "bg-card"}`}
          />
        ))}
      </div>
      <figcaption className="font-display text-xs font-bold text-cream-muted">{label}</figcaption>
    </figure>
  );
}

function Panel({
  title,
  tour,
  children,
}: {
  readonly title: string;
  /** `data-tour` hook for the new-player tour (lib/tour.ts). */
  readonly tour?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section data-tour={tour} className="game-card rise-in space-y-4 p-5 sm:p-7">
      <h2 className="title-game text-2xl uppercase sm:text-3xl">{title}</h2>
      {children}
    </section>
  );
}

export default function LearnPage() {
  const locale = useLocale();
  const t = strings[locale].learn;
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;

  return (
    <main className="mx-auto max-w-4xl space-y-6 py-4 sm:py-8">
      <header className="space-y-3 text-center">
        <p className="flex items-center justify-center gap-2 font-display text-xs font-bold tracking-[0.2em] text-gold uppercase">
          <LuGraduationCap aria-hidden className="size-4" />
          {t.eyebrow}
        </p>
        <h1 className="title-game text-4xl uppercase sm:text-5xl">{t.title}</h1>
        <p className="mx-auto max-w-2xl font-display text-sm font-bold text-cream/85">{t.subtitle}</p>
        <button
          type="button"
          onClick={() => saveTourState({ status: "active", step: 0 })}
          className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-hall-deep/70 px-4 py-1.5 font-display text-sm font-bold text-gold-bright transition-colors hover:bg-card"
        >
          <LuCompass aria-hidden className="size-4" />
          {strings[locale].tour.replay}
        </button>
      </header>

      <Panel title={t.demoTitle} tour="learn-demo">
        <p className="text-sm leading-relaxed text-cream-muted">{t.demoBody}</p>
        <LearnDemo />
      </Panel>

      <Panel title={t.stepsTitle}>
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((key, i) => (
            <li key={key} className="flex gap-3 rounded-2xl bg-hall-deep/60 p-4 ring-1 ring-white/5">
              <span className="gold-coin grid size-9 shrink-0 place-items-center rounded-full font-game text-base text-[#5a3409]">
                {i + 1}
              </span>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-cream">{t.steps[key].title}</h3>
                <p className="text-sm leading-relaxed text-cream-muted">{t.steps[key].body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      <Panel title={t.linesTitle} tour="learn-lines">
        <p className="text-sm leading-relaxed text-cream-muted">{t.linesBody}</p>
        <div className="flex flex-wrap justify-center gap-6">
          <LineGrid lit={[10, 11, 12, 13, 14]} label={t.rows} />
          <LineGrid lit={[2, 7, 12, 17, 22]} label={t.columns} />
          <LineGrid lit={[0, 6, 12, 18, 24]} label={t.diagonals} />
        </div>
      </Panel>

      <Panel title={t.tipsTitle}>
        <ul className="space-y-2">
          {TIPS.map((key) => (
            <li key={key} className="flex gap-3 text-sm leading-relaxed text-cream">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-gold-bright" />
              {t.tips[key]}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t.skillsTitle} tour="learn-skills">
        <p className="text-sm leading-relaxed text-cream-muted">{t.skillsBody}</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {SKILLS.map((effect) => (
            <li key={effect} className="space-y-2 text-center">
              <div className="aspect-square overflow-hidden rounded-xl ring-1 ring-gold/30">
                <SkillArt effectType={effect} size={160} className="size-full object-cover" />
              </div>
              <h3 className="font-display text-sm font-bold text-cream">{effectNames[effect]}</h3>
              <p className="text-xs leading-snug text-cream-muted">{t.skills[effect]}</p>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t.modesTitle}>
        <ul className="grid gap-3 sm:grid-cols-2">
          {MODES.map((key) => (
            <li key={key} className="rounded-2xl bg-hall-deep/60 p-4 ring-1 ring-white/5">
              <h3 className="font-display text-base font-bold text-cream">{t.modes[key].title}</h3>
              <p className="text-sm leading-relaxed text-cream-muted">{t.modes[key].body}</p>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t.rewardsTitle}>
        <p className="text-sm leading-relaxed text-cream-muted">{t.rewardsBody}</p>
        <div className="flex justify-center pt-2">
          <GiltButton as={Link} href="/play" className="min-w-48">
            {t.cta}
          </GiltButton>
        </div>
      </Panel>

      <Panel title={t.communityTitle}>
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-relaxed text-cream-muted">{t.communityBody}</p>
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-hall-deep px-4 py-2 font-display text-sm font-bold text-cream ring-1 ring-gold/40 transition-colors hover:ring-gold"
          >
            <XLogo className="size-4" />
            {t.communityCta}
          </a>
        </div>
      </Panel>
    </main>
  );
}
