"use client";

import { CELL_SWAP, markedCellsFor, MIN_PLAYERS } from "@thebingofi/engine";
import type { Address } from "viem";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { LuDoorOpen, LuVolume2, LuVolumeX } from "react-icons/lu";

import DraftBoard from "@/components/DraftBoard";
import ConnectWalletPrompt from "@/components/ConnectWalletPrompt";
import Dialog from "@/components/Dialog";
import Lobby from "@/components/Lobby";
import LoadoutPicker from "@/components/LoadoutPicker";
import MatchBoard from "@/components/MatchBoard";
import MatchResult from "@/components/MatchResult";
import MatchCoach from "@/components/tour/MatchCoach";
import PlayerList from "@/components/PlayerList";
import QuestNotifications from "@/components/QuestNotifications";
import SkillPanel from "@/components/SkillPanel";
import { useBoardSkins } from "@/hooks/useBoardSkins";
import { useDraftBoard } from "@/hooks/useDraftBoard";
import { useSecondsLeft } from "@/hooks/useSecondsLeft";
import { useJuice } from "@/hooks/useJuice";
import { useLocale } from "@thebingofi/i18n/react";
import { usePlazaShare } from "@/hooks/usePlazaShare";
import { useRoom } from "@/hooks/useRoom";
import { useSkillCatalog, KIND_SKILL } from "@/hooks/useSkillCatalog";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import {
  isCodeRoom,
  matchFlagsAt,
  resumedOtherRoom,
  type MatchEntryRequest,
  type MatchScreenFlags,
} from "@/lib/matchEntry";
import { boardAttachmentFrom } from "@/lib/matchShare";
import { getSessionNickname } from "@/lib/sessionStore";
import { setStoredLastBoard } from "@/lib/storage";

const MAX_LOADOUT_SIZE = 2;

/**
 * Half of the plan's 350ms phase cross-fade: with `mode="wait"` the outgoing
 * section plays this, then the incoming one does, so the whole swap is 350ms.
 */
const PHASE_FADE_SECONDS = 0.175;

/** A match's calls as the server counts them (engine callCount): called numbers plus Ghost-Called (locked) ones. */
function callCountOf(view: { calledNumbers: readonly number[]; lockedNumbers?: readonly number[] }): number {
  return view.calledNumbers.length + (view.lockedNumbers?.length ?? 0);
}

/**
 * The actual /play/match screen. Split out from the default export purely so
 * useSearchParams (reading ?code=/?mode=) has a Suspense boundary above it,
 * per Next's requirement for statically-analyzed pages - see PlayPage below.
 */
function PlayScreen() {
  const locale = useLocale();
  const t = strings[locale].play;
  const router = useRouter();
  const searchParams = useSearchParams();
  const code = searchParams.get("code");
  const requestedMode = searchParams.get("mode") === "standard" ? "standard" : "casual";

  const room = useRoom();
  // The one place server state turns into animation and sound. Everything it
  // reports is a reaction to a view that already arrived - see hooks/useJuice.ts.
  const juice = useJuice({
    phase: room.phase,
    match: room.state.match,
    myPlayerId: room.state.playerId,
    // The server's own skill:resolved log. A MatchView cannot tell a Nullify
    // from a skill that simply resolved, so this is the only honest source for
    // the clash - see lib/juice.ts's `skill_resolved`.
    resolutions: room.state.skillResolutions,
  });
  const reduceMotion = useReducedMotion();
  const draft = useDraftBoard();
  const wallet = useWallet();
  const boardSkins = useBoardSkins();
  const plazaShare = usePlazaShare();
  const attemptedJoin = useRef(false);
  const draftSeconds = useSecondsLeft(room.state.lobby?.phase === "draft" ? room.state.lobby.draftDeadline : undefined);

  // Quick Match / VS Bot / manual-create entry params (set by the Play hub -
  // see app/play/page.tsx). Only one of code/quick/bot/maxPlayers+public is
  // ever set for a given navigation, consumed once on mount below - same
  // pattern as the existing `code` query param.
  const quickSizeParam = searchParams.get("quick");
  const botLevelParam = searchParams.get("bot");
  const maxPlayersParam = searchParams.get("maxPlayers");
  const isPublicParam = searchParams.get("public") === "1";
  /** The new-player tour's first match (lib/tour.ts TUTORIAL_MATCH_HREF): the coach talks the player through it. */
  const tutorial = searchParams.get("tutorial") === "1";
  /** What this navigation asked for, frozen at mount: the URL itself changes once a code room is entered (below). */
  const [entryRequest] = useState<MatchEntryRequest>(() => ({
    code,
    quickSize: quickSizeParam ? Number(quickSizeParam) : null,
    botLevel: botLevelParam ? Number(botLevelParam) : null,
    mode: requestedMode,
  }));
  const [flags, setFlags] = useState<MatchScreenFlags>({ leaveDialogOpen: false, resumedOnEntry: false });
  // Both flags belong to one match (see matchFlagsAt). Settled while rendering,
  // so the next match never paints with the last one's Leave confirm or notice.
  const settledFlags = matchFlagsAt(room.phase, flags);
  if (settledFlags !== flags) setFlags(settledFlags);
  const setLeaveDialogOpen = (open: boolean) => setFlags((current) => ({ ...current, leaveDialogOpen: open }));
  const [resumeNoticeDismissed, setResumeNoticeDismissed] = useState(false);

  // Once room:state arrives the server is authoritative on `mode` (joining
  // via code, the room may already be "standard" regardless of the ?mode=
  // this tab was opened with) - the query param only decides what a fresh
  // room:create asks for.
  const mode = room.state.lobby?.mode ?? requestedMode;
  const isStandard = mode === "standard";

  const catalog = useSkillCatalog(isStandard);
  // Skins are cosmetic: only skills can go into a loadout.
  const equippable = catalog.catalog?.filter((entry) => entry.kind === KIND_SKILL) ?? [];
  const catalogSkillIds = equippable.map((entry) => entry.skillId);
  const skillEffects = new Map(equippable.map((entry) => [entry.skillId, entry.effectType]));
  const me = room.state.lobby?.players.find((player) => player.playerId === room.state.playerId);
  // The room's wallet is what the server checks the loadout against - the browser wallet may not even be connected.
  const ownership = useSkillOwnership(
    isStandard ? ((me?.wallet as Address | undefined) ?? wallet.address) : undefined,
    catalogSkillIds,
  );
  const ownedSkillIds = new Set(
    Array.from(ownership.balances.entries())
      .filter(([, balance]) => balance > 0n)
      .map(([skillId]) => skillId),
  );

  const [selectedSkillIds, setSelectedSkillIds] = useState<number[]>([]);
  /**
   * Purely visual: "Lock board" was pressed. Unlike everything the juice layer
   * drives, this is a REACTION TO A CLICK, not to a server view - the board is
   * only really locked once draft:submit's ack lands and the player's
   * `hasSubmittedBoard` flips - so the stamp says "your press registered", and
   * the section swap below is what says "the server agreed". Reset when the
   * draft section remounts at the next phase.
   */
  const [lockStamped, setLockStamped] = useState(false);

  /** The stamp + its thock, then the real emit - nothing about the submit itself changes. */
  function handleLockBoard() {
    setLockStamped(true);
    // Direct user-action feedback, not a server moment (see useJuice's `play`).
    juice.play("daub");
    room.submitDraft(draft.numbers);
  }

  useEffect(() => {
    if (attemptedJoin.current) return;
    attemptedJoin.current = true;

    const nickname = getSessionNickname();
    if (!nickname) {
      // An invite link opened by someone without a nickname: the hub asks for one, code already filled in.
      router.replace(code ? `/play?invite=${encodeURIComponent(code)}` : "/");
      return;
    }

    // A seat still held after a reload or a dropped connection wins over the URL's entry
    // (and an invite's finished room still shows its result).
    void room.resumeRoom(code).then((resumed) => {
      if (resumed) {
        setFlags((current) => ({ ...current, resumedOnEntry: true }));
        return;
      }
      if (code) {
        room.joinRoom(code, nickname);
      } else if (quickSizeParam) {
        room.quickMatch(nickname, Number(quickSizeParam), requestedMode);
      } else if (botLevelParam) {
        room.createBotRoom(nickname, Number(botLevelParam), requestedMode, tutorial);
      } else {
        room.createRoom(nickname, requestedMode === "standard" ? "standard" : undefined, {
          maxPlayers: maxPlayersParam ? Number(maxPlayersParam) : undefined,
          isPublic: isPublicParam,
        });
      }
    });
    // Run once on mount only - re-running on every render would re-create/re-join.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persists this player's own board (lib/storage.ts's setStoredLastBoard,
  // via the pure lib/matchShare.ts's boardAttachmentFrom) as soon as a match
  // finishes - independent of whether "Share to Clubhouse" below is ever
  // clicked, since /clubhouse's composer "Attach board" option (see
  // app/clubhouse/page.tsx) should have data available any time a player has
  // finished at least one match, not only right after sharing a result.
  // Re-runs (and simply overwrites with the same/newer data) on every
  // match:state received while finished, including after "Play Again" starts
  // and finishes a fresh match - a plain localStorage write is cheap enough
  // that re-saving identical data isn't worth guarding against.
  useEffect(() => {
    if (room.phase !== "finished" || !room.state.match) return;
    const stored = boardAttachmentFrom(room.state.match);
    if (stored) setStoredLastBoard(stored);
  }, [room.phase, room.state.match]);

  // A friends' room keeps its code in the URL, so a reload - or a seat that
  // timed out meanwhile - comes back to that room instead of opening a new one.
  // Quick Match and VS Bot rooms are never rejoined by code.
  const roomCode = room.state.code;
  const codeRoom =
    room.state.lobby !== null &&
    isCodeRoom(room.state.lobby) &&
    room.state.entryKind !== "quick" &&
    room.state.entryKind !== "bot";
  useEffect(() => {
    if (!roomCode || !codeRoom || code === roomCode) return;
    // Native history (synced with Next's router): no navigation, no remount.
    window.history.replaceState(null, "", `/play/match?code=${encodeURIComponent(roomCode)}`);
  }, [roomCode, codeRoom, code]);

  function handleLeave() {
    room.leaveRoom();
    router.push("/");
  }

  /** A full page load: the entry request is frozen at mount, so a client-side push would keep the old one. */
  function handleFallback(query: string) {
    room.leaveRoom();
    window.location.assign(`/play/match${query}`);
  }

  /** Nothing to show yet and the entry failed (bad code, full room, invalid nickname): the banner offers the way out. */
  const entryFailed = room.phase === null && room.state.error !== null;
  const showResumeNotice =
    settledFlags.resumedOnEntry &&
    !resumeNoticeDismissed &&
    room.state.lobby !== null &&
    room.phase !== "finished" &&
    resumedOtherRoom(entryRequest, room.state.lobby);
  /** Draft and a live match have no Leave of their own (the lobby and the result screen do). */
  const canLeaveMatch = room.phase === "draft" || room.phase === "playing";

  /**
   * Rematch. A room friends made or joined by code goes back to its own
   * lobby (room:rematch - same code, same seats, everyone's screen follows).
   * Quick Match and VS Bot leave the finished room and immediately start a
   * fresh one of the SAME kind, staying on /play/match.
   * Both emits share one ordered socket connection, so the server always
   * sees room:leave before the next room:create/quick/createBot. The KIND
   * of room comes from the just-left room's own view (captured before
   * leaveRoom's ack resets it) - whoever entered it by Room Browser or got
   * back in after a reconnect too - with this tab's entry path as the
   * fallback for a server that does not send `autoStart` yet.
   */
  function handlePlayAgain() {
    const nickname = getSessionNickname();
    if (!nickname) {
      router.push("/");
      return;
    }
    const entryKind = room.state.entryKind;
    const lobby = room.state.lobby;
    const bot = lobby?.players.find((player) => player.isBot);
    const quick = lobby?.autoStart || entryKind === "quick";
    // A room friends share by code stays together: back to its own lobby.
    if (!quick && !bot && entryKind !== "bot") {
      room.rematch();
      return;
    }
    room.leaveRoom();
    if (quick && (lobby || quickSizeParam)) {
      room.quickMatch(nickname, lobby?.maxPlayers ?? Number(quickSizeParam), lobby?.mode ?? requestedMode);
    } else if (bot?.botLevel ?? botLevelParam) {
      room.createBotRoom(nickname, bot?.botLevel ?? Number(botLevelParam), lobby?.mode ?? requestedMode);
    } else {
      room.createRoom(nickname, mode === "standard" ? "standard" : undefined, {
        maxPlayers: maxPlayersParam ? Number(maxPlayersParam) : undefined,
        isPublic: isPublicParam,
      });
    }
  }

  /**
   * "Share to Clubhouse" (docs/social-growth.mdx; née Plaza): builds a `result` PlazaAttachment
   * from real state already held by this room session (hooks/useRoom.ts's
   * `state.match`/`state.matchEnded`) - never invented numbers. `won`/`lines`/
   * `calls` read straight off the viewer's own MatchView entry; `opponent`
   * only names someone when it's unambiguous (the winner when this player
   * lost, or the sole other player in a 1v1 win - omitted for a >2-player
   * win, where "the opponent" isn't a single person). Navigates to /clubhouse
   * only after the plaza:send ack succeeds, so a rate-limit/validation error
   * (hooks/usePlazaShare.ts's `error`) stays visible on this screen instead
   * of being lost mid-navigation.
   */
  function handleShareToPlaza() {
    const view = room.state.match;
    const playerId = room.state.playerId;
    const nickname = getSessionNickname();
    if (!view || !playerId || !nickname) return;

    const me = view.players.find((player) => player.playerId === playerId);
    if (!me) return;

    const winnerId = room.state.matchEnded?.winnerId ?? view.winnerId ?? null;
    const won = winnerId === playerId;
    const others = view.players.filter((player) => player.playerId !== playerId);
    const opponent = won
      ? others.length === 1
        ? others[0]?.nickname
        : undefined
      : (others.find((player) => player.playerId === winnerId)?.nickname ?? others[0]?.nickname);

    plazaShare
      .shareResult({
        nickname,
        text: t.result.shareText,
        won,
        lines: me.lineCount,
        calls: callCountOf(view),
        opponent,
      })
      // Straight to Posts, where the shared result now sits (the Clubhouse opens on Activity otherwise).
      .then(() => router.push("/clubhouse?tab=posts"))
      .catch(() => {
        // Intentionally ignored here - hooks/usePlazaShare.ts already
        // captured the error in its own `error` state, surfaced via
        // MatchResult's `shareError` prop below.
      });
  }

  /** Skill card played: CELL_SWAP needs one board click first (where its number goes, see MatchBoard's skillSelection); the rest act on the card's number and cast immediately. */
  function handleActivateSkill(effectType: string) {
    if (effectType === CELL_SWAP) {
      room.armSkillSelection(effectType, 1);
    } else {
      room.castSkill(effectType);
    }
  }

  /** Tapping a card equips it on the spot - there is no separate Save step to forget before Lock Board. */
  function toggleLoadoutSkill(skillId: number) {
    const next = selectedSkillIds.includes(skillId)
      ? selectedSkillIds.filter((id) => id !== skillId)
      : [...selectedSkillIds, skillId];
    if (next.length > MAX_LOADOUT_SIZE) return;
    setSelectedSkillIds(next);
    room.setLoadout(next);
  }

  function handleLinkWallet() {
    if (!wallet.address) return;
    room.linkWallet(wallet.address, wallet.signMessage);
  }

  const isHost = room.state.lobby?.hostId === room.state.playerId;

  // Skills On means skills on: once the wallet is linked and ownership is read,
  // equip the skills this wallet owns (up to the loadout cap) without asking.
  const autoEquipped = useRef(false);
  const ownedActiveIds = equippable
    .filter((entry) => entry.active && ownedSkillIds.has(entry.skillId))
    .map((entry) => entry.skillId)
    .join(",");
  const canEquip = room.phase === "lobby" || room.phase === "draft";
  useEffect(() => {
    if (autoEquipped.current || !isStandard || !canEquip || !me?.wallet || !ownedActiveIds) return;
    autoEquipped.current = true;
    const pick = me.loadout?.length
      ? [...me.loadout]
      : ownedActiveIds.split(",").map(Number).slice(0, MAX_LOADOUT_SIZE);
    setSelectedSkillIds(pick);
    if (!me.loadout?.length) room.setLoadout(pick);
  }, [isStandard, canEquip, me?.wallet, me?.loadout, ownedActiveIds, room]);

  /*
   * What the result card counts up. Both numbers come STRAIGHT off the
   * finished MatchView - the viewer's own completed lines and how many
   * numbers the room called - which is the same pair handleShareToPlaza
   * already sends to the Clubhouse. Nothing the server sends carries XP or a
   * season-point figure (match:ended is `{ winnerId, reason? }`), so there is
   * none to show and none is invented here.
   */
  const finishedView = room.state.match;
  const finishedMe = finishedView?.players.find((player) => player.playerId === room.state.playerId);
  const finishedStats =
    finishedView && finishedMe ? { lines: finishedMe.lineCount, calls: callCountOf(finishedView) } : undefined;
  const finishedBoard = finishedView?.board
    ? {
        numbers: finishedView.board,
        marked: markedCellsFor(
          finishedView.board,
          new Set(finishedView.calledNumbers),
          new Set(finishedView.ghostNumbers ?? []),
          finishedView.daubedCells ?? [],
        ),
      }
    : undefined;

  const loadoutPicker = (
    <LoadoutPicker
      catalog={equippable}
      ownedSkillIds={ownedSkillIds}
      selected={selectedSkillIds}
      savedLoadout={me?.loadout}
      catalogLoading={catalog.loading}
      catalogError={catalog.error}
      ownershipLoading={ownership.loading}
      ownershipError={ownership.error}
      saving={room.state.pending}
      onToggle={toggleLoadoutSkill}
      onRetryCatalog={catalog.reload}
      onRetryOwnership={ownership.reload}
    />
  );

  return (
    <main className="mx-auto max-w-3xl space-y-5 py-4">
      <div className="flex items-center justify-center gap-3">
        <h1 className="text-center font-regal text-2xl font-bold uppercase tracking-[0.08em] text-gilt">{t.title}</h1>
        {/*
         * Sound is on by default and only this button turns it off (reduced
         * motion deliberately does not - motion and audio are separate
         * choices). `aria-pressed` carries the state, and the preference is
         * persisted by lib/sfx.ts.
         *
         * M5 (Task 2 review round 1): no `aria-label` here on purpose - an
         * override would replace the accessible name outright, and
         * `sound.aria` ("Toggle sound") does not contain the visible label
         * text (WCAG 2.5.3 Label in Name). The two spans below are mutually
         * exclusive by breakpoint (`sm:inline` / `sm:hidden`), so exactly one
         * is ever in the accessibility tree and it always matches what's on
         * screen, visible or not.
         */}
        <button
          type="button"
          aria-pressed={!juice.muted}
          onClick={juice.toggleMute}
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-night/50 px-3 py-1.5 font-display text-xs font-semibold text-ice/70 transition-colors hover:bg-white/10 hover:text-frost focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frost"
        >
          {juice.muted ? <LuVolumeX aria-hidden className="size-4" /> : <LuVolume2 aria-hidden className="size-4" />}
          <span className="hidden sm:inline">{juice.muted ? strings[locale].sound.off : strings[locale].sound.on}</span>
          <span className="sr-only sm:hidden">
            {juice.muted ? strings[locale].sound.off : strings[locale].sound.on}
          </span>
        </button>
        {canLeaveMatch && (
          // Same label-in-name rule as the sound button above: no aria-label, one visible span per breakpoint.
          <button
            type="button"
            onClick={() => setLeaveDialogOpen(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-night/50 px-3 py-1.5 font-display text-xs font-semibold text-ice/70 transition-colors hover:border-red-400/50 hover:bg-red-950/40 hover:text-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frost"
          >
            <LuDoorOpen aria-hidden className="size-4" />
            <span className="hidden sm:inline">{t.leaveMatch}</span>
            <span className="sr-only sm:hidden">{t.leaveMatch}</span>
          </button>
        )}
      </div>

      {room.state.error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-sm text-red-200 backdrop-blur-md"
        >
          <span>{errorMessage(strings[locale], room.state.error.code, room.state.error.message)}</span>
          {/* Dismissing a failed entry would only bring back "Connecting..." over nothing. */}
          <button
            type="button"
            onClick={entryFailed ? () => router.push("/play") : room.clearError}
            className="shrink-0 rounded-full border border-red-400/50 px-3 py-0.5 font-display text-xs font-semibold hover:bg-red-900/60"
          >
            {entryFailed ? t.backToPlay : strings[locale].common.dismiss}
          </button>
        </div>
      )}

      {showResumeNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-night/70 px-4 py-2.5 text-sm text-cream backdrop-blur-md"
        >
          <span>{t.resumedNotice}</span>
          <button
            type="button"
            onClick={() => setResumeNoticeDismissed(true)}
            className="shrink-0 rounded-full border border-gold/50 px-3 py-0.5 font-display text-xs font-semibold hover:bg-gold/15"
          >
            {strings[locale].common.dismiss}
          </button>
        </div>
      )}

      {/* An in-app confirm (never window.confirm): leaving a live match forfeits it. */}
      <Dialog
        open={settledFlags.leaveDialogOpen && canLeaveMatch}
        title={t.leaveConfirm.title}
        description={room.phase === "playing" ? t.leaveConfirm.forfeit : t.leaveConfirm.draft}
        onClose={() => setLeaveDialogOpen(false)}
      >
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => setLeaveDialogOpen(false)}
            className="rounded-full bg-card-raised px-6 py-2.5 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep"
          >
            {t.leaveConfirm.stay}
          </button>
          <button
            type="button"
            onClick={() => {
              setLeaveDialogOpen(false);
              handleLeave();
            }}
            className="rounded-full border border-red-400/50 bg-red-950/60 px-6 py-2.5 font-display text-sm font-bold text-red-200 transition-colors hover:bg-red-900/70"
          >
            {t.leaveConfirm.leave}
          </button>
        </div>
      </Dialog>

      <QuestNotifications notifications={room.state.questNotifications} />

      {/*
       * One section at a time, cross-faded on `phase_changed`. `mode="wait"`
       * keeps the outgoing screen until it has left, so lobby -> draft ->
       * playing -> finished reads as one flow instead of a cut; reduced
       * motion collapses it to an instant swap (duration 0), and the
       * incoming section is fully interactive either way.
       *
       * M6 (Task 2 review round 1): this wrapper animating `y` makes it a
       * new containing block for any `position: fixed` descendant. Nothing
       * under it uses `fixed` today (Lobby/DraftBoard/MatchBoard/SkillPanel/
       * MatchResult/LoadoutPicker all checked), so this is latent - but a
       * future overlay meant to escape the page (Task 3's card-flight?)
       * would get trapped inside this box instead.
       */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={room.phase ?? "connecting"}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          // `pointerEvents: "none"` during exit (M2): `mode="wait"` keeps the
          // outgoing section mounted for PHASE_FADE_SECONDS, and without this
          // it stays clickable - e.g. "Lock board" could fire after the
          // server has already moved the phase to `playing`. Harmless
          // server-side (the emit is rejected), but a needless window.
          exit={{ opacity: 0, y: -8, pointerEvents: "none" }}
          transition={{ duration: reduceMotion ? 0 : PHASE_FADE_SECONDS, ease: "easeOut" }}
        >
          {room.phase === null && !room.state.error && (
            <p className="text-center text-sm text-ice/55">{t.connecting}</p>
          )}

          {room.phase === "lobby" && room.state.lobby && (
            <Lobby
              code={room.state.code ?? ""}
              players={room.state.lobby.players}
              hostId={room.state.lobby.hostId}
              mode={room.state.lobby.mode}
              maxPlayers={room.state.lobby.maxPlayers}
              visibility={room.state.lobby.visibility}
              isQuickMatch={room.state.lobby.autoStart || room.state.entryKind === "quick"}
              playerId={room.state.playerId ?? ""}
              isHost={isHost}
              canStart={room.state.lobby.players.length >= MIN_PLAYERS}
              pending={room.state.pending}
              onStartDraft={room.startDraft}
              onLeave={handleLeave}
              onFallback={handleFallback}
              connectedWalletAddress={wallet.address}
              walletLinkPending={room.state.pending}
              onLinkWallet={handleLinkWallet}
              skillEffects={skillEffects}
              loadoutPicker={loadoutPicker}
            />
          )}

          {room.phase === "draft" && room.state.lobby && (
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
                  {room.state.lobby.mode === "standard" && (
                    <div className="space-y-2 rounded-2xl border border-gold/30 bg-night/40 p-3">
                      <h3 className="font-display text-sm font-bold text-gold">{t.lobby.loadoutTitle}</h3>
                      {me?.wallet ? (
                        loadoutPicker
                      ) : wallet.address ? (
                        <button
                          type="button"
                          onClick={handleLinkWallet}
                          disabled={room.state.pending}
                          className="rounded-full bg-glacier-deep px-5 py-2 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          {room.state.pending ? t.lobby.linkWalletPending : t.lobby.linkWallet}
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
                      skins={boardSkins}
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
                    onAnimationEnd={() => setLockStamped(false)}
                  >
                    <button
                      type="button"
                      onClick={handleLockBoard}
                      disabled={room.state.pending || !draft.validation.valid}
                      className="block rounded-full bg-glacier-deep px-10 py-2.5 font-display text-base font-bold text-frost shadow-lg shadow-glacier-deep/40 transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      {t.draft.lockBoard}
                    </button>
                  </span>
                </>
              )}
              <PlayerList
                players={room.state.lobby.players}
                hostId={room.state.lobby.hostId}
                mode={room.state.lobby.mode}
                skillEffects={skillEffects}
              />
            </section>
          )}

          {room.phase === "playing" && room.state.match && (
            <div className="space-y-6">
              <MatchBoard
                view={room.state.match}
                playerId={room.state.playerId ?? ""}
                onCall={room.callNumber}
                pending={room.state.pending}
                skillSelection={room.state.skillSelection}
                onSelectSkillCell={room.selectSkillCell}
                onActivateSkill={handleActivateSkill}
                skins={boardSkins}
                juice={juice}
              />
              <SkillPanel
                view={room.state.match}
                viewerPlayerId={room.state.playerId ?? ""}
                pending={room.state.pending}
                selection={room.state.skillSelection}
                resolutions={room.state.skillResolutions}
                onCancelSelection={room.cancelSkillSelection}
                onNullify={() => room.respondSkill(true)}
                onPass={() => room.respondSkill(false)}
              />
            </div>
          )}

          {room.phase === "finished" && (
            <MatchResult
              winnerId={room.state.matchEnded?.winnerId ?? room.state.match?.winnerId ?? null}
              reason={room.state.matchEnded?.reason}
              tieLost={!!room.state.playerId && !!room.state.matchEnded?.tiedWith?.includes(room.state.playerId)}
              players={room.state.match?.players ?? room.state.lobby?.players ?? []}
              viewerPlayerId={room.state.playerId}
              // The same two real numbers handleShareToPlaza sends to the
              // Clubhouse, read straight off the finished view - never invented.
              stats={finishedStats}
              board={finishedBoard}
              // The `match_won` event starts the win/lose sequence; the
              // win/lose NOTE comes from useJuice's own sound table, not from
              // the card.
              juice={juice}
              onBackToLanding={() => router.push("/")}
              onPlayAgain={handlePlayAgain}
              // Only offered for an organically completed match (a real
              // winnerId - see handleShareToPlaza's doc) - a cancelled match
              // (player left/disconnected, no winner) has no honest "won/
              // lost" outcome to share.
              onShareToPlaza={
                (room.state.matchEnded?.winnerId ?? room.state.match?.winnerId) &&
                room.state.match &&
                room.state.playerId
                  ? handleShareToPlaza
                  : undefined
              }
              sharePending={plazaShare.sharing}
              shareError={plazaShare.error}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {tutorial && (
        <MatchCoach
          phase={room.phase === "draft" || room.phase === "playing" || room.phase === "finished" ? room.phase : "other"}
          boardLocked={me?.hasSubmittedBoard ?? false}
          // Unknown until the first match:state lands: the coach waits rather than guessing whose turn it is.
          myTurn={room.state.match ? room.state.match.currentTurnPlayerId === room.state.playerId : null}
          lineCount={room.state.match?.players.find((p) => p.playerId === room.state.playerId)?.lineCount ?? 0}
          won={
            (room.state.matchEnded?.winnerId ?? room.state.match?.winnerId) === room.state.playerId &&
            room.state.playerId !== null
          }
        />
      )}
    </main>
  );
}

export default function PlayPage() {
  const locale = useLocale();

  return (
    <Suspense
      fallback={
        <main className="py-10">
          <p className="text-center text-sm text-ice/55">{strings[locale].common.loading}</p>
        </main>
      }
    >
      <PlayScreen />
    </Suspense>
  );
}
