"use client";

import { useState } from "react";
import { LuArrowLeft, LuCrown, LuShield, LuTrophy } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import ActivityFeed from "@/components/clubhouse/ActivityFeed";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import PlayerLink from "@/components/PlayerLink";
import PlazaAvatar from "@/components/PlazaAvatar";
import type { useClubs } from "@/hooks/useClubs";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { countText } from "@/lib/plural";

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));

function TagBadge({ tag, large = false }: { readonly tag: string; readonly large?: boolean }) {
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-lg bg-[image:var(--gradient-gilt)] font-display font-bold text-[#3b2405] shadow-[var(--glow-gilt-strong)] ${
        large ? "h-12 min-w-14 px-2 text-lg" : "h-7 min-w-10 px-1.5 text-xs"
      }`}
    >
      {tag}
    </span>
  );
}

export interface ClubPanelProps {
  readonly clubs: ReturnType<typeof useClubs>;
  /** The viewer's nickname ("" until set) - shown on the roster when they found or join. */
  readonly nickname: string;
  readonly muted: ReadonlySet<string>;
  readonly onSetNickname: (value: string) => void;
}

/**
 * The Clubhouse's Club tab: found or join a club (30 players at most), work
 * toward its weekly win goal together, and climb the weekly Club Battle,
 * where each club scores its top 10 members' wins.
 */
export default function ClubPanel({ clubs, nickname, muted, onSetNickname }: ClubPanelProps) {
  const locale = useLocale();
  const t = strings[locale].clubhouse.clubs;
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  // Founding or joining puts the player's name on a roster, so ask for one right here.
  const saveName = () => {
    if (nameDraft.trim()) onSetNickname(nameDraft.trim());
  };
  const nicknameGate = !nickname && (
    // A div, not a form: it also sits inside the found-a-club form.
    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-hall-deep/80 p-3">
      <span className="w-full text-xs text-cream-muted">{t.needName}</span>
      <input
        aria-label={strings[locale].clubhouse.nicknameLabel}
        placeholder={strings[locale].clubhouse.nicknameLabel}
        value={nameDraft}
        maxLength={24}
        onChange={(event) => setNameDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            saveName();
          }
        }}
        className="min-w-0 flex-1 rounded-full bg-card px-4 py-2 text-sm text-cream placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
      />
      <button
        type="button"
        onClick={saveName}
        disabled={!nameDraft.trim()}
        className="rounded-full bg-card-raised px-4 py-2 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep disabled:opacity-40"
      >
        {strings[locale].clubhouse.nicknameSave}
      </button>
    </div>
  );

  const errorBox = clubs.error && (
    <p role="alert" className="rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted">
      {errorMessage(strings[locale], clubs.error.code, clubs.error.message)}
    </p>
  );

  const battle = (
    <section className="relative rounded-3xl bg-card p-5 card-lit">
      <GiltFrame corners={false} className="rounded-3xl" />
      <h2 className="flex items-center gap-2 font-display text-base font-bold text-cream">
        <LuTrophy aria-hidden className="size-5 text-gold-bright" />
        {t.battleTitle}
      </h2>
      <p className="mb-3 text-xs text-cream-muted">{t.battleHint}</p>
      {clubs.standings === null ? (
        <div aria-busy className="h-24 animate-pulse rounded-2xl bg-card-raised/40" />
      ) : clubs.standings.length === 0 ? (
        <p className="py-6 text-center text-sm text-cream-muted">{t.empty}</p>
      ) : (
        <ol className="divide-y divide-gold/10">
          {clubs.standings.map((club) => (
            <li key={club.id} className="flex items-center gap-3 py-2.5">
              <span className="w-6 text-center font-display text-sm font-bold text-cream-muted tabular-nums">
                {club.rank}
              </span>
              <TagBadge tag={club.tag} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-sm font-bold text-cream">{club.name}</span>
                <span className="text-xs text-cream-muted">{fill(t.members, { count: club.members })}</span>
              </span>
              <span className="font-display text-sm font-bold text-gold-bright tabular-nums">{club.score}</span>
              <button
                type="button"
                onClick={() => clubs.view(club.id)}
                className="rounded-full bg-card-raised px-3 py-1 font-display text-xs font-bold text-cream transition-colors hover:bg-arctic-deep"
              >
                {t.view}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );

  if (clubs.open) {
    const { club, events } = clubs.open;
    const isMine = clubs.mine === club.id;
    // `reached` stays true once the week's goal is sealed, whoever joins or leaves later.
    const done = club.goal.reached || club.goal.progress >= club.goal.target;
    const percent = Math.min(100, Math.round((club.goal.progress / club.goal.target) * 100));
    return (
      <div className="space-y-4">
        {!isMine && (
          <button
            type="button"
            onClick={clubs.close}
            className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-cream-muted hover:text-cream"
          >
            <LuArrowLeft aria-hidden className="size-4" />
            {t.back}
          </button>
        )}
        {errorBox}
        {!clubs.mine && nicknameGate}

        <section className="relative space-y-4 rounded-3xl bg-card p-5 card-lit">
          <GiltFrame className="rounded-3xl" />
          <div className="relative flex items-center gap-4">
            <TagBadge tag={club.tag} large />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-regal text-xl font-bold uppercase tracking-[0.06em] text-cream">
                {club.name}
              </h2>
              <p className="text-xs text-cream-muted">
                {fill(t.members, { count: club.members })} ·{" "}
                {fill(countText(t.rankLine, club.score), { rank: club.rank })}
              </p>
            </div>
            {!clubs.mine && (
              <GiltButton
                type="button"
                disabled={clubs.pending || !nickname}
                onClick={() => clubs.join(club.id, nickname)}
              >
                {t.join}
              </GiltButton>
            )}
          </div>

          <div className="relative space-y-1.5">
            <div className="flex items-baseline justify-between">
              <h3 className="font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{t.goalTitle}</h3>
              <span className="font-display text-sm font-bold text-cream tabular-nums">
                {done ? t.goalDone : fill(t.goalLine, { progress: club.goal.progress, target: club.goal.target })}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={club.goal.target}
              aria-valuenow={club.goal.progress}
              className="h-3 overflow-hidden rounded-full bg-hall-deep"
            >
              <div
                className="h-full rounded-full bg-[image:var(--gradient-gilt)] shadow-[var(--glow-gilt-strong)] transition-[width] duration-700"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        </section>

        <section className="relative rounded-3xl bg-card p-5 card-lit">
          <GiltFrame corners={false} className="rounded-3xl" />
          <h3 className="mb-3 font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{t.roster}</h3>
          <ol className="space-y-2">
            {club.roster.map((member, index) => (
              <li key={`${member.nickname}-${index}`} className="flex items-center gap-3 text-sm">
                <span className="w-5 text-right font-display text-xs font-bold text-cream-muted tabular-nums">
                  {index + 1}
                </span>
                <PlazaAvatar nickname={member.nickname} className="size-8 text-[11px]" />
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <PlayerLink
                    nickname={member.nickname}
                    wallet={member.wallet}
                    className="truncate font-display font-bold text-cream"
                  />
                  {member.owner && <LuCrown aria-label={t.owner} className="size-3.5 shrink-0 text-gold-bright" />}
                  {member.me && (
                    <span className="rounded-full bg-arctic-deep px-1.5 font-display text-[10px] font-bold text-frost">
                      {t.you}
                    </span>
                  )}
                </span>
                <span className="font-display text-sm font-bold text-cream tabular-nums">
                  {countText(t.winsCount, member.wins)}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="px-1 font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{t.clubFeed}</h3>
          <ActivityFeed
            events={events}
            hasMore={false}
            muted={muted}
            onLoadMore={() => undefined}
            onStamp={clubs.react}
          />
        </section>

        {isMine && battle}

        {isMine && (
          <div className="flex justify-center">
            <button
              type="button"
              disabled={clubs.pending}
              onClick={() => {
                if (!confirmLeave) return setConfirmLeave(true);
                // Disarmed here: the button unmounts with the club, so no blur would reset it,
                // and the next club's Leave would go on one tap. The found-a-club form comes
                // back too, so it starts empty.
                setConfirmLeave(false);
                setName("");
                setTag("");
                clubs.leave();
              }}
              onBlur={() => setConfirmLeave(false)}
              className="rounded-full px-4 py-2 font-display text-sm font-bold text-cream-muted transition-colors hover:bg-hall-deep hover:text-red-300"
            >
              {confirmLeave ? t.confirmLeave : t.leave}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorBox}
      {!clubs.mine && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            clubs.create(name, tag, nickname);
          }}
          className="relative space-y-3 rounded-3xl bg-card p-5 card-lit"
        >
          <GiltFrame className="rounded-3xl" />
          <div className="relative flex items-start gap-3">
            <LuShield aria-hidden className="mt-0.5 size-6 shrink-0 text-gold-bright" />
            <div>
              <h2 className="font-display text-base font-bold text-cream">{t.createTitle}</h2>
              <p className="text-xs text-cream-muted">{t.createHint}</p>
            </div>
          </div>
          <div className="relative">{nicknameGate}</div>
          <div className="relative flex flex-wrap gap-2">
            <input
              aria-label={t.nameLabel}
              placeholder={t.nameLabel}
              value={name}
              maxLength={24}
              onChange={(event) => setName(event.target.value)}
              className="min-w-0 flex-[3] rounded-full bg-hall-deep px-4 py-2 text-sm text-cream placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            />
            <input
              aria-label={t.tagLabel}
              placeholder={t.tagLabel}
              value={tag}
              maxLength={4}
              onChange={(event) => setTag(event.target.value.toUpperCase())}
              className="w-24 flex-1 rounded-full bg-hall-deep px-4 py-2 text-sm uppercase text-cream placeholder:normal-case placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            />
            <GiltButton type="submit" disabled={clubs.pending || !nickname || name.trim().length < 3 || tag.length < 2}>
              {t.create}
            </GiltButton>
          </div>
        </form>
      )}

      {battle}
    </div>
  );
}
