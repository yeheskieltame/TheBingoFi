"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { LobbyPlayerView, LobbyView } from "@thebingofi/protocol";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { truncateAddress } from "@/lib/chain";
import { loadoutNames } from "@/lib/loadoutNames";
import ConnectWalletPrompt from "@/components/ConnectWalletPrompt";
import PlayerList from "@/components/PlayerList";

const NO_SKILLS: ReadonlyMap<number, string> = new Map();
/** How long a Quick Match may sit unfilled before the lobby offers a way out (load test: size 5 often never fills). */
const QUICK_FALLBACK_MS = 30_000;
const FALLBACK_BOT_LEVEL = 3;
const MIN_QUICK_SIZE = 2;

export interface LobbyProps {
  readonly code: string;
  readonly players: readonly LobbyPlayerView[];
  readonly hostId: string;
  readonly mode: LobbyView["mode"];
  /** Room capacity, 2-5 - paired with players.length to render "X/Y players". */
  readonly maxPlayers: number;
  /** "public" rooms are discoverable via room:list/room:quick, "private" are code-only. */
  readonly visibility: LobbyView["visibility"];
  /** True when this room was entered via Quick Match (client-side only, see hooks/useRoom.ts's RoomEntryKind) - hides the host "start draft" button in favor of an "auto-starts when full" note, since Quick Match rooms auto-advance to draft server-side with no draft:start call at all. */
  readonly isQuickMatch: boolean;
  readonly playerId: string;
  readonly isHost: boolean;
  readonly canStart: boolean;
  readonly pending: boolean;
  readonly onStartDraft: () => void;
  readonly onLeave: () => void;
  /** Leave this Quick Match for another entry (a `/play/match` query), offered once the room has waited too long. */
  readonly onFallback?: (query: string) => void;
  /** Connected wallet address (see hooks/useWallet.ts), if any - independent of whether it's linked to THIS room yet. */
  readonly connectedWalletAddress?: string;
  readonly walletLinkPending?: boolean;
  readonly onLinkWallet?: () => void;
  /** Catalog skillId -> effectType, so loadouts read as skill names (see PlayerList). */
  readonly skillEffects?: ReadonlyMap<number, string>;
  /** Rendered loadout picker subtree (see components/LoadoutPicker.tsx) - /play/match's page.tsx owns the on-chain catalog/ownership fetching, Lobby just slots it in once wallet-linked. */
  readonly loadoutPicker?: ReactNode;
}

/** Dumb: pre-match lobby - room code to share (with copy), seat count + visibility badge, player list + loadouts ("standard" mode only), wallet-link CTA, host-only "start draft" action (or an auto-start note for Quick Match rooms), leave action. */
export default function Lobby({
  code,
  players,
  hostId,
  mode,
  maxPlayers,
  visibility,
  isQuickMatch,
  playerId,
  isHost,
  canStart,
  pending,
  onStartDraft,
  onLeave,
  onFallback,
  connectedWalletAddress,
  walletLinkPending,
  onLinkWallet,
  skillEffects = NO_SKILLS,
  loadoutPicker,
}: LobbyProps) {
  const locale = useLocale();
  const t = strings[locale].play;
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const me = players.find((player) => player.playerId === playerId);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [slowFill, setSlowFill] = useState(false);

  useEffect(() => {
    if (!isQuickMatch) return;
    const timer = setTimeout(() => setSlowFill(true), QUICK_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [isQuickMatch]);

  const modeQuery = mode === "standard" ? "&mode=standard" : "";

  function copy(what: "code" | "link") {
    // The invite drops a friend straight into this room; one without a nickname is sent to the hub's Join tab with the code filled in.
    const text = what === "code" ? code : `${window.location.origin}/play/match?code=${encodeURIComponent(code)}`;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(what);
        setTimeout(() => setCopied(null), 2000);
      })
      .catch(() => undefined);
  }

  return (
    <section className="space-y-4 rounded-3xl border border-white/10 bg-night/55 p-4 backdrop-blur-md sm:p-6">
      <h2 className="text-center font-display text-xl font-bold text-frost">{t.lobby.title}</h2>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-night/50 p-3 sm:gap-3">
        <dl className="flex items-baseline gap-2">
          <dt className="text-xs uppercase tracking-wide text-ice/45">{t.roomCodeLabel}</dt>
          <dd className="font-mono text-xl font-bold tracking-[0.2em] text-frost sm:text-2xl sm:tracking-[0.3em]">
            {code}
          </dd>
        </dl>
        <button
          type="button"
          onClick={() => copy("code")}
          className="rounded-full border border-white/15 px-3 py-1 font-display text-xs font-semibold text-ice transition-colors hover:border-white/35 hover:text-frost"
        >
          {copied === "code" ? t.lobby.roomCodeCopied : t.lobby.roomCodeCopy}
        </button>
        <button
          type="button"
          onClick={() => copy("link")}
          className="rounded-full border border-gold/50 bg-gold/10 px-3 py-1 font-display text-xs font-semibold text-gold-bright transition-colors hover:border-gold hover:bg-gold/20"
        >
          {copied === "link" ? t.lobby.inviteCopied : t.lobby.inviteCopy}
        </button>
        <span className="ml-auto rounded-full border border-white/15 px-3 py-1 font-display text-xs font-bold text-frost">
          {t.lobby.playersCount.replace("{count}", String(players.length)).replace("{max}", String(maxPlayers))}
        </span>
        <span
          className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
            visibility === "public" ? "border-glacier/60 bg-glacier/15 text-frost" : "border-white/15 text-ice/60"
          }`}
        >
          {visibility === "public" ? t.lobby.visibilityPublic : t.lobby.visibilityPrivate}
        </span>
      </div>

      {/* No boards exist before the draft, so no "board ready" column either. */}
      <PlayerList players={players} hostId={hostId} mode={mode} skillEffects={skillEffects} showBoardStatus={false} />

      {mode === "standard" && (
        <section className="space-y-3 rounded-2xl border border-white/10 bg-night/40 p-3">
          <h3 className="font-display text-sm font-bold text-frost">{t.lobby.loadoutTitle}</h3>
          <p className="text-sm text-ice/70">
            {t.lobby.walletLabel}: <span className="break-all font-mono">{me?.wallet ?? t.lobby.walletNotLinked}</span>
          </p>

          {!me?.wallet && (
            <div className="space-y-1">
              {connectedWalletAddress ? (
                <button
                  type="button"
                  onClick={onLinkWallet}
                  disabled={walletLinkPending}
                  className="rounded-full bg-glacier-deep px-5 py-2 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {walletLinkPending
                    ? t.lobby.linkWalletPending
                    : `${t.lobby.linkWallet} (${truncateAddress(connectedWalletAddress)})`}
                </button>
              ) : (
                <ConnectWalletPrompt />
              )}
            </div>
          )}

          {me?.wallet && (
            <>
              <p className="text-xs text-frost/70">✓ {t.lobby.walletLinked}</p>
              {loadoutPicker}
            </>
          )}

          <p className="text-xs text-ice/50">{t.lobby.loadoutNote}</p>

          <div>
            <h4 className="text-xs uppercase tracking-wide text-ice/45">{t.lobby.loadoutPlayersTitle}</h4>
            <ul className="mt-1 space-y-1 text-xs text-ice/70">
              {players.map((player) => (
                <li key={player.playerId}>
                  {player.wallet ? (
                    <Link href={`/profile/${player.wallet}`} className="hover:underline">
                      {player.nickname}
                    </Link>
                  ) : (
                    player.nickname
                  )}
                  :{" "}
                  {player.loadout && player.loadout.length > 0
                    ? loadoutNames(player.loadout, skillEffects, effectNames)
                    : t.lobby.loadoutNone}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {isQuickMatch ? (
        <div className="space-y-3">
          <p className="rounded-2xl border border-glacier/40 bg-glacier/15 px-4 py-2.5 text-center text-sm text-frost/85">
            {t.lobby.waitingForPlayers} {players.length}/{maxPlayers} · {t.lobby.autoStartNote}
          </p>
          {slowFill && onFallback && (
            <div className="space-y-2 text-center">
              <p className="text-xs text-amber-200">{t.lobby.slowFill}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onFallback(`?bot=${FALLBACK_BOT_LEVEL}${modeQuery}`)}
                  className="rounded-full bg-glacier-deep px-5 py-2 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier"
                >
                  {t.lobby.slowFillBot}
                </button>
                {maxPlayers > MIN_QUICK_SIZE && (
                  <button
                    type="button"
                    onClick={() => onFallback(`?quick=${MIN_QUICK_SIZE}${modeQuery}`)}
                    className="rounded-full border border-white/15 px-5 py-2 font-display text-sm font-semibold text-ice/80 transition-colors hover:border-white/35 hover:text-frost"
                  >
                    {t.lobby.slowFillSmaller}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : isHost ? (
        <div className="space-y-1">
          <button
            type="button"
            onClick={onStartDraft}
            disabled={pending || !canStart}
            className="w-full rounded-full bg-glacier-deep px-8 py-2.5 font-display text-base font-bold text-frost shadow-lg shadow-glacier-deep/40 transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
          >
            {t.lobby.startDraft}
          </button>
          {!canStart && <p className="text-center text-xs text-amber-200">{t.lobby.needMorePlayers}</p>}
        </div>
      ) : (
        // A guest has nothing to press here: say who starts the match.
        <p className="rounded-2xl border border-white/10 bg-night/40 px-4 py-2.5 text-center text-sm text-frost/85">
          {t.lobby.waitingForHost.replace("{name}", () => {
            const host = players.find((player) => player.playerId === hostId);
            return host ? host.nickname : t.lobby.host;
          })}
        </p>
      )}

      <button
        type="button"
        onClick={onLeave}
        className="mx-auto block rounded-full border border-white/15 px-5 py-1.5 font-display text-sm font-semibold text-ice/70 transition-colors hover:border-white/35 hover:text-frost"
      >
        {t.leaveRoom}
      </button>
    </section>
  );
}
