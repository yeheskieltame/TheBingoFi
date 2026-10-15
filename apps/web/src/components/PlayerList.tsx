"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import type { LobbyPlayerView, LobbyView } from "@thebingofi/protocol";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { loadoutNames } from "@/lib/loadoutNames";
import { displayName } from "@/lib/playerName";

/** Long enough to notice a seat filling, short enough that a 5-player room does not feel like a slideshow. */
const ROW_MOTION_SECONDS = 0.22;

const NO_SKILLS: ReadonlyMap<number, string> = new Map();

export interface PlayerListProps {
  readonly players: readonly LobbyPlayerView[];
  readonly hostId: string;
  /** When "standard", adds wallet/loadout columns (players[].wallet/loadout are public, see server/API.md). Omit/casual hides them. */
  readonly mode?: LobbyView["mode"];
  /** Catalog skillId -> effectType, so a loadout reads as skill names (lib/loadoutNames.ts). Empty while the catalog loads. */
  readonly skillEffects?: ReadonlyMap<number, string>;
  /** The "board ready" column - off in the lobby, where nobody has a board yet. */
  readonly showBoardStatus?: boolean;
}

/**
 * Dumb table of room players: nickname, host flag, connection, board-submit
 * status (+ wallet/loadout in "standard" mode). Used by Lobby and /play/match's
 * draft phase. Nickname links to `/profile/<wallet>` when the player has one
 * linked (`wallet` is public per server/API.md, regardless of room mode) -
 * plain text otherwise, since there's no address to link to.
 */
export default function PlayerList({
  players,
  hostId,
  mode,
  skillEffects = NO_SKILLS,
  showBoardStatus = true,
}: PlayerListProps) {
  const locale = useLocale();
  const dict = strings[locale];
  const t = dict.play.lobby;
  const showLoadout = mode === "standard";
  const effectNames: Record<string, string> = dict.play.skills.effectNames;
  // A seat appearing or emptying is a real event in a lobby, so it gets a
  // small slide instead of a jump cut. Reduced motion collapses it to an
  // instant swap - the row content is identical either way.
  const reduceMotion = useReducedMotion();
  const rowTransition = { duration: reduceMotion ? 0 : ROW_MOTION_SECONDS, ease: "easeOut" } as const;

  return (
    // Up to 5 columns: on phones the table gets wider than the screen, so it's left
    // to scroll horizontally instead of forcing its text to stack into single letters.
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[20rem] border-collapse text-left text-xs sm:text-sm">
        <caption className="mb-2 text-left text-xs uppercase tracking-wide text-ice/45">{t.playersTitle}</caption>
        <thead>
          <tr className="border-b border-white/10 text-xs uppercase tracking-wide text-ice/40">
            <th scope="col" className="py-1 pr-2">
              {strings[locale].landing.nicknameLabel}
            </th>
            <th scope="col" className="py-1 pr-2">
              {t.host}
            </th>
            <th scope="col" className="py-1 pr-2">
              {t.connected}
            </th>
            {showBoardStatus && (
              <th scope="col" className="py-1 pr-2">
                {t.submitted}
              </th>
            )}
            {showLoadout && (
              <th scope="col" className="py-1 pr-2">
                {t.loadoutLabel}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {players.map((player) => (
              <motion.tr
                key={player.playerId}
                layout={!reduceMotion}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={rowTransition}
                className="border-b border-white/5"
              >
                <td className="py-2 pr-2 font-display font-bold text-frost">
                  {player.wallet ? (
                    <Link href={`/profile/${player.wallet}`} className="hover:underline">
                      {displayName(player, dict)}
                    </Link>
                  ) : (
                    displayName(player, dict)
                  )}
                  {player.isBot && (
                    <span className="ml-1.5 rounded-full border border-amber-300/60 px-2 py-0.5 align-middle text-[10px] font-bold uppercase text-amber-200">
                      {t.botBadge}
                    </span>
                  )}
                </td>
                <td className="py-2 pr-2 text-ice/50">{player.playerId === hostId ? t.host : ""}</td>
                <td className="py-2 pr-2">
                  <span className={player.connected ? "text-frost/75" : "text-red-300"}>
                    {player.connected ? t.connected : t.disconnected}
                  </span>
                </td>
                {showBoardStatus && (
                  <td className="py-2 pr-2 text-ice/70">{player.hasSubmittedBoard ? t.submitted : t.waiting}</td>
                )}
                {showLoadout && (
                  <td className="py-2 pr-2 text-ice/70">
                    {player.botSkills?.length
                      ? player.botSkills.map((effect) => effectNames[effect] ?? effect).join(", ")
                      : player.loadout && player.loadout.length > 0
                        ? loadoutNames(player.loadout, skillEffects, effectNames)
                        : t.loadoutNone}
                  </td>
                )}
              </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </table>
    </div>
  );
}
