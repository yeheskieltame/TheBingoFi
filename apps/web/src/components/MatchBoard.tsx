"use client";

import { useState } from "react";
import { markedCellsFor } from "@thebingofi/engine";
import type { MatchView } from "@thebingofi/protocol";
import Image from "next/image";
import { LuSparkle } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import type { SkillSelectionState } from "@/hooks/useRoom";
import { strings } from "@/i18n";
import type { BoardSkin } from "@/lib/boardSkins";
import { displayName } from "@/lib/playerName";
import BingoLetters from "@/components/BingoLetters";

export interface MatchBoardProps {
  readonly view: MatchView;
  readonly playerId: string;
  readonly onCall: (number: number) => void;
  readonly pending: boolean;
  /** WILD_DAUB/CELL_SWAP cell selection in progress, if any - see hooks/useRoom.ts. While set, own board cells select skill targets instead of calling numbers. */
  readonly skillSelection?: SkillSelectionState | null;
  readonly onSelectSkillCell?: (index: number) => void;
  /** Board-number -> owned-skill artwork (hooks/useBoardSkins.ts), empty when no skill is owned/wallet isn't connected - cosmetic only, see lib/boardSkins.ts. */
  readonly skins?: ReadonlyMap<number, BoardSkin>;
}

/**
 * Keeps skinned-cell numbers legible over arbitrary artwork regardless of the
 * per-state scrim color below (task brief's "number legibility is the core
 * of the game"): a dark drop shadow plus a wider soft glow behind the glyph.
 */
const SKIN_TEXT_SHADOW = "[text-shadow:0_1px_2px_rgba(0,0,0,0.85),0_0_6px_rgba(0,0,0,0.6)]";

/**
 * Dumb: the "playing" phase. The own board IS the number picker — every
 * board contains all 25 numbers, so on your turn you call by clicking an
 * unmarked cell of your own board (no separate 1-25 grid; calling an
 * already-marked-for-you number is never beneficial anyway). Line progress
 * renders as B-I-N-G-O letters (1 garis = B ... 5 = BINGO).
 */
export default function MatchBoard({
  view,
  playerId,
  onCall,
  pending,
  skillSelection,
  onSelectSkillCell,
  skins,
}: MatchBoardProps) {
  const locale = useLocale();
  const dict = strings[locale];
  const t = dict.play.match;
  const calledSet = new Set(view.calledNumbers);
  const isMyTurn = view.status === "in_progress" && view.currentTurnPlayerId === playerId;
  const currentTurnPlayer = view.players.find((p) => p.playerId === view.currentTurnPlayerId);
  const me = view.players.find((p) => p.playerId === playerId);
  const selecting = Boolean(skillSelection && onSelectSkillCell);

  const marks = view.board
    ? markedCellsFor(view.board, calledSet, new Set(view.ghostNumbers ?? []), view.daubedCells ?? [])
    : [];
  // Which cells were JUST marked on this render - used for the daub animation,
  // the most frequent moment in the game (BRIEF.md §4). Compared during render
  // (not via an effect) so the animation runs on the same frame.
  const marksKey = marks.map((m) => (m ? "1" : "0")).join("");
  const [prevMarksKey, setPrevMarksKey] = useState(marksKey);
  if (prevMarksKey !== marksKey) setPrevMarksKey(marksKey);
  const justMarked = (index: number) => marks[index] === true && prevMarksKey[index] === "0";
  const canCall = isMyTurn && !selecting && !pending;

  return (
    <section className="space-y-5 rounded-3xl border border-white/10 bg-night/55 p-4 backdrop-blur-md sm:p-6">
      {/* BINGO progress = the top of the screen: biggest, highest up. */}
      <div className="flex flex-col items-center gap-3">
        <BingoLetters count={me?.lineCount ?? 0} />

        {view.status === "in_progress" && (
          <p
            role="status"
            className={`rounded-full px-5 py-2 text-center font-display text-sm font-bold transition-colors ${
              isMyTurn
                ? "bg-frost text-glacier-ink shadow-lg shadow-frost/25"
                : "border border-white/15 bg-night/50 text-ice/70"
            }`}
          >
            {isMyTurn
              ? t.yourTurn
              : `${t.waitingTurn}: ${currentTurnPlayer ? displayName(currentTurnPlayer, dict) : ""}`}
          </p>
        )}
      </div>

      {/* Own board = where numbers are called. Four cell states are clearly
          distinguished: marked (solid white), clickable on my turn (glacier
          blue + hover lift), skill target (yellow), and idle (glass). */}
      <div className="flex flex-col items-center gap-2">
        {canCall && <p className="font-display text-xs font-semibold text-glacier">{t.callHint}</p>}
        {/* Board width follows available width (cells are `aspect-square`,
            not fixed `size-*`) - with a fixed size, 5 cells + gap exceed
            small phone screens and the board gets clipped. */}
        {view.board && (
          <div className="w-full max-w-[21rem] rounded-3xl bg-night/40 p-2 ring-1 ring-white/10 sm:max-w-[24rem] sm:p-2.5">
            <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
              {marks.map((marked, index) => {
                const number = view.board![index]!;
                const skin = skins?.get(number);
                if (selecting) {
                  const picked = skillSelection!.cells.includes(index);
                  if (skin) {
                    return (
                      <button
                        key={index}
                        type="button"
                        aria-pressed={picked}
                        onClick={() => onSelectSkillCell!(index)}
                        title={`${t.skinLabel}: ${skin.skillName}`}
                        className={`group relative aspect-square w-full overflow-hidden rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                          picked
                            ? "-translate-y-0.5 shadow-lg shadow-amber-400/30 ring-2 ring-amber-200"
                            : "ring-1 ring-amber-300/60 hover:-translate-y-0.5"
                        }`}
                      >
                        <Image src={skin.imageUrl} alt="" fill sizes="80px" className="object-cover" />
                        <span
                          aria-hidden
                          className={`absolute inset-0 transition-colors ${
                            picked ? "bg-amber-400/80" : "bg-amber-950/35 group-hover:bg-amber-400/25"
                          }`}
                        />
                        <LuSparkle
                          aria-hidden
                          className="absolute right-1 top-1 z-20 size-2.5 text-white/85 drop-shadow sm:size-3"
                        />
                        <span
                          className={`relative z-10 ${SKIN_TEXT_SHADOW} ${picked ? "text-glacier-ink" : "text-frost"}`}
                        >
                          {number}
                        </span>
                      </button>
                    );
                  }
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={picked}
                      onClick={() => onSelectSkillCell!(index)}
                      className={`aspect-square w-full rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                        picked
                          ? "-translate-y-0.5 bg-amber-400 text-glacier-ink shadow-lg shadow-amber-400/30 ring-2 ring-amber-200"
                          : "bg-white/8 text-frost ring-1 ring-amber-300/40 hover:-translate-y-0.5 hover:bg-amber-400/20"
                      }`}
                    >
                      {number}
                    </button>
                  );
                }
                const callable = canCall && !marked;
                if (skin) {
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={marked}
                      disabled={!callable}
                      onClick={callable ? () => onCall(number) : undefined}
                      title={`${t.skinLabel}: ${skin.skillName}`}
                      className={`group relative aspect-square w-full overflow-hidden rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                        justMarked(index) ? "animate-daub" : ""
                      } ${
                        marked
                          ? "shadow-lg shadow-frost/20 ring-1 ring-frost"
                          : callable
                            ? "ring-1 ring-glacier hover:-translate-y-0.5 hover:shadow-lg hover:shadow-glacier/30"
                            : "ring-1 ring-white/10"
                      }`}
                    >
                      <Image src={skin.imageUrl} alt="" fill sizes="80px" className="object-cover" />
                      <span
                        aria-hidden
                        className={`absolute inset-0 transition-colors ${
                          marked
                            ? "bg-frost/65"
                            : callable
                              ? "bg-glacier-deep/55 group-hover:bg-glacier/65"
                              : "bg-slate-950/55"
                        }`}
                      />
                      <LuSparkle
                        aria-hidden
                        className="absolute right-1 top-1 z-20 size-2.5 text-white/85 drop-shadow sm:size-3"
                      />
                      <span
                        className={`relative z-10 ${SKIN_TEXT_SHADOW} ${
                          marked ? "text-glacier-ink" : callable ? "text-frost" : "text-ice/60"
                        }`}
                      >
                        {number}
                      </span>
                    </button>
                  );
                }
                return (
                  <button
                    key={index}
                    type="button"
                    aria-pressed={marked}
                    disabled={!callable}
                    onClick={callable ? () => onCall(number) : undefined}
                    className={`aspect-square w-full rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                      justMarked(index) ? "animate-daub" : ""
                    } ${
                      marked
                        ? "bg-frost text-glacier-ink shadow-lg shadow-frost/20 ring-1 ring-frost"
                        : callable
                          ? "bg-glacier-deep text-frost ring-1 ring-glacier hover:-translate-y-0.5 hover:bg-glacier hover:shadow-lg hover:shadow-glacier/30"
                          : "bg-white/6 text-ice/50 ring-1 ring-white/10"
                    }`}
                  >
                    {number}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <h3 className="text-xs uppercase tracking-wide text-ice/45">{t.calledNumbers}</h3>
        {view.calledNumbers.length === 0 ? (
          <p className="text-xs text-ice/40">{t.noCallsYet}</p>
        ) : (
          <ol className="flex flex-wrap gap-1">
            {view.calledNumbers.map((number, index) => (
              <li
                key={number}
                className={`flex size-7 items-center justify-center rounded-full font-display text-xs font-bold ${
                  index === view.calledNumbers.length - 1
                    ? "bg-glacier text-frost ring-2 ring-frost/60"
                    : "bg-white/8 text-ice/70"
                }`}
              >
                {number}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="space-y-1.5">
        <h3 className="text-xs uppercase tracking-wide text-ice/45">{t.playersTitle}</h3>
        <ul className="space-y-1.5">
          {view.players.map((player) => {
            const turn = player.playerId === view.currentTurnPlayerId;
            return (
              <li
                key={player.playerId}
                className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 ${
                  turn ? "bg-white/10 ring-1 ring-frost/40" : "bg-night/40 ring-1 ring-white/8"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {turn && (
                    <span aria-hidden className="text-xs text-frost">
                      ▶
                    </span>
                  )}
                  <span className="truncate font-display text-sm font-bold text-frost">
                    {displayName(player, dict)}
                  </span>
                </span>
                <BingoLetters count={player.lineCount} compact />
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
