"use client";

import type { ReactNode } from "react";
import type { LobbyPlayerView, LobbyView } from "@thebingofi/protocol";

import ConnectWalletPrompt from "@/components/ConnectWalletPrompt";
import DraftBoard from "@/components/DraftBoard";
import PlayerList from "@/components/PlayerList";
import type { useDraftBoard } from "@/hooks/useDraftBoard";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import type { BoardSkin } from "@/lib/boardSkins";

/** The draft phase: arrange the board (and, with skills on, pick the loadout), then Lock Board. */
export default function DraftPhase({
  lobby,
  me,
  draft,
  draftSeconds,
  loadoutPicker,
  connectedWalletAddress,
  pending,
  onLinkWallet,
  skins,
  lockStamped,
  onLockBoard,
  onLockStampEnd,
  skillEffects,
}: {
  readonly lobby: LobbyView;
  readonly me: LobbyPlayerView | undefined;
  readonly draft: ReturnType<typeof useDraftBoard>;
  readonly draftSeconds: number | null;
  readonly loadoutPicker: ReactNode;
  readonly connectedWalletAddress: string | undefined;
  readonly pending: boolean;
  readonly onLinkWallet: () => void;
  readonly skins: ReadonlyMap<number, BoardSkin>;
  /** "Lock board" was pressed (a reaction to the click, see the match page). */
  readonly lockStamped: boolean;
  readonly onLockBoard: () => void;
  readonly onLockStampEnd: () => void;
  readonly skillEffects: ReadonlyMap<number, string>;
}) {
  const locale = useLocale();
  const t = strings[locale].play;

  return (
    <section className="space-y-4 rounded-3xl border border-white/10 bg-night/55 p-4 backdrop-blur-md sm:p-6">
      {me?.hasSubmittedBoard ? (
        /*
         * THE stamp. It is deliberately on the CONFIRMATION, not on
         * the button: the whole draft body is replaced the moment
         * draft:submit's ack lands (measured locally at under one
         * 12fps video frame), so an animation on the button never
         * survives its own click - and stamping the server's answer
         * is the honest moment anyway. `animate-stamp` plays once,
         * on mount, because this element only ever mounts when the
         * board really is locked.
         */
        <p className="animate-stamp mx-auto w-fit rounded-full border border-frost/35 bg-white/8 px-6 py-2 text-center text-sm text-ice/80">
          {t.draft.locked}
        </p>
      ) : (
        <>
          {/* Draft phase heading: DraftBoard itself only renders the grid. */}
          <h2 className="text-center font-display text-xl font-bold text-frost">{t.draft.title}</h2>
          {/* VS Bot / Quick Match with skills skip the lobby, so the loadout is picked here. */}
          {lobby.mode === "standard" && (
            <div className="space-y-2 rounded-2xl border border-gold/30 bg-night/40 p-3">
              <h3 className="font-display text-sm font-bold text-gold">{t.lobby.loadoutTitle}</h3>
              {me?.wallet ? (
                loadoutPicker
              ) : connectedWalletAddress ? (
                <button
                  type="button"
                  onClick={onLinkWallet}
                  disabled={pending}
                  className="rounded-full bg-glacier-deep px-5 py-2 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {pending ? t.lobby.linkWalletPending : t.lobby.linkWallet}
                </button>
              ) : (
                <ConnectWalletPrompt />
              )}
            </div>
          )}
          {draftSeconds !== null && (
            <p className="text-center text-xs tabular-nums text-ice/60">
              {t.draft.autoArrange.replace("{seconds}", String(draftSeconds))}
            </p>
          )}
          {/* As wide as the board, so the tutorial coach can sit beside it rather than over Shuffle and Lock Board. */}
          <div data-tour="draft-board" className="mx-auto max-w-[24rem]">
            <DraftBoard
              numbers={draft.numbers}
              selectedIndex={draft.selectedIndex}
              onSelectCell={draft.selectCell}
              onSwapCells={draft.swapCells}
              onShuffle={draft.shuffle}
              valid={draft.validation.valid}
              validationError={draft.validation.error}
              skins={skins}
            />
          </div>
          {/*
           * The stamp is on this WRAPPER, not on the button: clicking
           * sets `room.state.pending` synchronously, so the button is
           * already at `disabled:opacity-30` by the first animated
           * frame and swallowed the flash. The wrapper is never
           * disabled, so the squash and the ring read at full strength
           * while the request is in flight.
           */}
          <span
            data-tour="lock-board"
            className={`mx-auto block w-fit rounded-full ${lockStamped ? "animate-stamp" : ""}`}
            onAnimationEnd={onLockStampEnd}
          >
            <button
              type="button"
              onClick={onLockBoard}
              disabled={pending || !draft.validation.valid}
              className="block rounded-full bg-glacier-deep px-10 py-2.5 font-display text-base font-bold text-frost shadow-lg shadow-glacier-deep/40 transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
            >
              {t.draft.lockBoard}
            </button>
          </span>
        </>
      )}
      <PlayerList players={lobby.players} hostId={lobby.hostId} mode={lobby.mode} skillEffects={skillEffects} />
    </section>
  );
}
