"use client";

import botArt from "@thebingofi/ui/assets/cards/bot.webp";
import friendsArt from "@thebingofi/ui/assets/cards/friends.webp";
import quickArt from "@thebingofi/ui/assets/cards/quick.webp";
import rankedArt from "@thebingofi/ui/assets/cards/ranked.webp";
import { MAX_PLAYERS, MIN_PLAYERS } from "@thebingofi/engine";
import type { RoomSummary } from "@thebingofi/protocol";
import Image, { type StaticImageData } from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { LuLock } from "react-icons/lu";

import Dialog from "@/components/Dialog";
import NicknameField from "@/components/NicknameField";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import Sparkle from "@/components/ornament/Sparkle";
import { useSession } from "@/components/SessionProvider";
import Tilt3D from "@/components/Tilt3D";
import { useLocale } from "@thebingofi/i18n/react";
import { useRoom } from "@/hooks/useRoom";
import { strings } from "@/i18n";
import { legacyMatchQuery } from "@/lib/playHub";

/** Player-count choices for Quick Match / Create Room segmented buttons - docs/gameplay.mdx's "pick the player count (2–5)". */
const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
/** Bot difficulty ladder, 1 (near-random) to 10 (always optimal) - server's bot/bot.ts MIN_BOT_LEVEL/MAX_BOT_LEVEL, mirrored here since that module isn't exported to the client. */
const BOT_LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);
/** Room Browser auto-refresh interval (manual refresh button always available too). */
const ROOM_LIST_POLL_MS = 10_000;
/** Default bot difficulty - the middle of the "beat it, but not on the first try" band. */
const DEFAULT_BOT_LEVEL = 3;

/** Which options dialog is open; null = none. Ranked is absent on purpose - it is locked and opens nothing. */
type ModeId = "quick" | "bot" | "friends";
/** The three ways into a room with friends, picked by a segmented control inside one dialog. */
type FriendsTab = "create" | "join" | "browser";

/** The three cards that open an options dialog, in grid order. Ranked is not here: it is locked and opens nothing. */
const OPEN_CARDS = [
  { id: "quick", art: quickArt },
  { id: "bot", art: botArt },
  { id: "friends", art: friendsArt },
] as const satisfies readonly { readonly id: ModeId; readonly art: StaticImageData }[];

/**
 * A mode card is a SOLID surface with its art inside it (spec 2026-09-04 §1):
 * the illustration fills the card, a `hall-deep` scrim grounds it into the
 * bottom edge, and hovering lifts the card to `card-raised` instead of casting
 * the old blue glow.
 */
const CARD_CLASS =
  "group relative block aspect-[300/520] w-full overflow-hidden rounded-3xl bg-card card-lit transition-colors duration-300 hover:bg-card-raised";

const CARD_ART_CLASS = "object-cover object-center transition-transform duration-500 group-hover:scale-105";

/** The scrim under every mode card's art - short and soft, so the title printed inside the artwork stays readable. */
const CARD_SCRIM_CLASS =
  "absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-hall-deep via-hall-deep/30 to-transparent";

/**
 * Each dialog's primary action (spec 2026-09-04 §4: "primary actions ->
 * GiltButton"). The plaque owns the shape, the gilt edge, the finials, the
 * `font-regal` caps and the disabled treatment, so all this adds is the full
 * width the dialog's footer button has always had.
 */
const PRIMARY_BUTTON_CLASS = "w-full";

const COUNT_BUTTON_CLASS = "size-11 rounded-full font-display text-base font-bold transition-all";

/** Segmented/stepper buttons share one resting look: a `hall-deep` well that raises on hover. */
const CHOICE_IDLE_CLASS = "bg-hall-deep text-cream-muted hover:bg-card-raised hover:text-cream";
/** ...and one selected look: the arctic pill. */
const CHOICE_ACTIVE_CLASS = "bg-arctic text-cream shadow-lg shadow-black/30";

/** Skills on/off for Quick Match and VS Bot: "on" opens the room in Standard mode. */
function SkillsToggle({
  on,
  onChange,
  hint,
}: {
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
  readonly hint: string;
}) {
  const t = strings[useLocale()].landing.quickMatch;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
        {t.skillsLabel}
      </legend>
      <div className="flex justify-center gap-2">
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={on === value}
            onClick={() => onChange(value)}
            className={`rounded-full px-5 py-2 font-display text-sm font-bold transition-all ${on === value ? CHOICE_ACTIVE_CLASS : CHOICE_IDLE_CLASS}`}
          >
            {value ? t.skillsOn : t.skillsOff}
          </button>
        ))}
      </div>
      {on && <p className="text-center text-xs text-gold">{hint}</p>}
    </fieldset>
  );
}

/**
 * The Play hub: the one screen that picks HOW to get into a match - Quick
 * Match, VS Bot, With Friends (create a room / join by code / browse open
 * rooms), and Ranked, which is locked until the first season exists.
 *
 * Like the landing page it replaces as the entry point, every path here only
 * ever NAVIGATES to /play/match with query params (?quick=, ?bot=, ?code=,
 * ?mode=&maxPlayers=&public=) - the room:create/room:quick/room:createBot/
 * room:join socket calls all happen once on /play/match's mount
 * (hooks/useRoom.ts + app/play/match/page.tsx), so a single socket connection
 * owns the whole room session from creation onward. The one exception is the
 * open-room list (room:list), issued from here because it is read-only and
 * has to live-poll while the player is still deciding. `invite` is a room
 * code from an invite link opened without a nickname: the hub opens straight
 * on the Join tab with the code filled in.
 */
function PlayHub({ invite }: { readonly invite: string | null }) {
  const locale = useLocale();
  const t = strings[locale].landing;
  const hub = strings[locale].playHub;
  const router = useRouter();
  const { listRooms } = useRoom();

  // Session-scoped identity (Phase 17): the ACTIVE account's nickname
  // (components/SessionProvider.tsx) - hydration-safe by construction, since
  // the session's server snapshot is the fresh-guest constant, so the page
  // body's NicknameField renders empty on both sides of hydration and the
  // real value swaps in right after.
  const session = useSession();
  const nickname = session.nickname;
  const trimmedNickname = nickname.trim();
  const hasNickname = trimmedNickname.length > 0;

  const [openMode, setOpenMode] = useState<ModeId | null>(invite ? "friends" : null);
  const [friendsTab, setFriendsTab] = useState<FriendsTab>(invite ? "join" : "create");

  const [quickSize, setQuickSize] = useState<number>(MIN_PLAYERS);
  const [botLevel, setBotLevel] = useState<number>(DEFAULT_BOT_LEVEL);
  const [quickSkills, setQuickSkills] = useState(false);
  const [botSkills, setBotSkills] = useState(true);

  const [createSize, setCreateSize] = useState<number>(MAX_PLAYERS);
  const [createMode, setCreateMode] = useState<"casual" | "standard">("casual");
  const [createPublic, setCreatePublic] = useState(false);

  const [joinCode, setJoinCode] = useState(invite ?? "");

  const [rooms, setRooms] = useState<readonly RoomSummary[] | null>(null);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [roomsLoading, setRoomsLoading] = useState(false);

  /** The open-room list is only live while it is on screen - no socket chatter behind a closed dialog. */
  const browsing = openMode === "friends" && friendsTab === "browser";

  // Only sets state from inside the promise callbacks (never synchronously
  // at the top) - safe to call directly from the effect below (initial
  // fetch + 10s poll) per react-hooks/set-state-in-effect. The "loading"
  // flag is tracked separately by handleRefreshRooms below (a plain click
  // handler, not an effect), so the background poll never flickers a
  // loading state - only an explicit manual refresh does.
  const fetchRooms = useCallback(() => {
    return listRooms()
      .then((list) => {
        setRooms(list);
        setRoomsError(null);
      })
      .catch((err: unknown) => {
        setRoomsError(err instanceof Error ? err.message : "Failed to load rooms");
      });
  }, [listRooms]);

  useEffect(() => {
    if (!browsing) return;
    fetchRooms();
    const interval = setInterval(fetchRooms, ROOM_LIST_POLL_MS);
    return () => clearInterval(interval);
  }, [browsing, fetchRooms]);

  function handleRefreshRooms() {
    setRoomsLoading(true);
    fetchRooms().finally(() => setRoomsLoading(false));
  }

  // Writes into the active account's scope - see lib/storage.ts's setNicknameFor.
  const handleNicknameChange = session.setNickname;

  function goToMatch(query: string) {
    session.setNickname(trimmedNickname);
    router.push(`/play/match${query}`);
  }

  function handleQuickMatch(size: number) {
    if (!hasNickname) return;
    goToMatch(`?quick=${size}${quickSkills ? "&mode=standard" : ""}`);
  }

  function handleVsBot(level: number) {
    if (!hasNickname) return;
    goToMatch(`?bot=${level}${botSkills ? "&mode=standard" : ""}`);
  }

  function handleJoinRoom(code: string) {
    const trimmedCode = code.trim();
    if (!hasNickname || !trimmedCode) return;
    goToMatch(`?code=${encodeURIComponent(trimmedCode)}`);
  }

  function handleCreateRoom(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasNickname) return;
    const params = new URLSearchParams();
    if (createMode === "standard") params.set("mode", "standard");
    params.set("maxPlayers", String(createSize));
    if (createPublic) params.set("public", "1");
    goToMatch(`?${params.toString()}`);
  }

  function handleJoinByCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    handleJoinRoom(joinCode);
  }

  /** The card titles printed over the art (the art itself carries no text), also the dialog headers. */
  const cardLabels: Record<ModeId, string> = {
    quick: t.quickMatch.title,
    bot: t.vsBot.title,
    friends: hub.withFriends,
  };

  const friendsTabs: readonly { readonly id: FriendsTab; readonly label: string }[] = [
    { id: "create", label: hub.createTab },
    { id: "join", label: hub.joinTab },
    { id: "browser", label: hub.browserTab },
  ];

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 py-4">
      <header className="flex flex-col items-center gap-2 text-center">
        {/* The hub keeps its own centred header (no micro-label, no action slot). */}
        <h1 className="flex items-center gap-3">
          <Sparkle className="twinkle size-4 shrink-0 sm:size-5" />
          <span className="title-game text-4xl uppercase leading-tight sm:text-5xl">{hub.title}</span>
          <Sparkle className="twinkle size-4 shrink-0 sm:size-5" />
        </h1>
        <p className="font-display text-sm font-bold text-cream/90">{hub.subtitle}</p>
      </header>

      {/* Nickname sits above the cards: it is needed by every mode, so it is
          asked for once here instead of four times. Each dialog repeats the
          field (same stored value) so a player who skipped it can still fill
          it in without closing the dialog. */}
      <div data-tour="nickname" className="relative mx-auto w-full max-w-sm rounded-2xl bg-card p-4 card-lit">
        <GiltFrame className="rounded-2xl" />
        <NicknameField id="nickname-hub" value={nickname} onChange={handleNicknameChange} />
      </div>

      <section
        aria-label={t.modePickerLabel}
        data-tour="play-modes"
        className="mx-auto grid w-full max-w-xs grid-cols-1 gap-4 sm:max-w-2xl sm:grid-cols-2"
      >
        {/* Each card is a collectible slab tilting after the pointer - the
            Animated Cards reference's values (components/Tilt3D.tsx). */}
        {OPEN_CARDS.map((card) => (
          <Tilt3D key={card.id} radius="rounded-3xl" depth={10}>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={openMode === card.id}
              onClick={() => setOpenMode(card.id)}
              className={CARD_CLASS}
            >
              <Image src={card.art} alt="" fill sizes="(max-width: 640px) 80vw, 320px" className={CARD_ART_CLASS} />
              <span aria-hidden className={CARD_SCRIM_CLASS} />
              {/* The art leaves its lower third dark for this title; the
                  title is also the button's accessible name. */}
              <span className="absolute inset-x-0 bottom-[9%] text-balance px-4 text-center">
                <span className="title-game text-2xl uppercase leading-tight sm:text-3xl">{cardLabels[card.id]}</span>
              </span>
              {/* GILT (spec 2026-09-04 §4): a pure overlay on a card that is
                already `relative` - the button's own box, hit area and
                handler are untouched. */}
              <GiltFrame className="rounded-3xl" />
            </button>
          </Tilt3D>
        ))}

        {/*
         * Ranked is LOCKED: there is no season, no ranked queue and no ranked
         * server mode yet, so the card is inert - a PLAIN element, NOT a
         * `role="button"` with a `tabIndex`: a tab stop that announces itself
         * as a button and then does nothing when activated is worse than no
         * tab stop at all. The state is carried by the visible title + "coming
         * soon" copy inside the card (both readable, neither aria-hidden),
         * with `aria-label`/`aria-disabled` on the container as a hint, and
         * there is no click handler, so it can never navigate anywhere.
         */}
        <Tilt3D radius="rounded-3xl" depth={10}>
          <div
            aria-disabled="true"
            className="relative aspect-[300/520] w-full overflow-hidden rounded-3xl bg-card card-lit"
            aria-label={`${hub.rankedTitle} - ${hub.rankedLocked}`}
          >
            <Image
              src={rankedArt}
              alt=""
              fill
              sizes="(max-width: 640px) 80vw, 320px"
              className="object-cover object-center opacity-40 saturate-50"
            />
            <span aria-hidden className="absolute inset-0 bg-hall-deep/45" />
            {/* Ornament only: the card stays inert - no handler, no tab stop,
              no role - and the frame is `pointer-events-none`. */}
            <GiltFrame className="rounded-3xl" />
            <div className="absolute inset-0 flex flex-col items-center justify-end gap-2 pb-[14%]">
              {/* The lock is the card's emblem, so it is the one gold thing on
                a deliberately dimmed card: a gilt-framed disc with a gold
                glyph (spec 2026-09-04 §4's "Ranked lock badge in gold"). The
                hairline arrives as a `GiltFrame` OVERLAY rather than a
                `.gilt-edge` class on the disc itself - that class's mask
                clips the element's whole subtree, glyph included. */}
              <span
                aria-hidden
                className="relative grid size-11 place-items-center rounded-full bg-hall-deep text-gold"
              >
                <GiltFrame corners={false} className="rounded-full" />
                <LuLock className="size-5" />
              </span>
              <span className="font-regal text-xl font-bold uppercase tracking-[0.08em] text-gold/80">
                {hub.rankedTitle}
              </span>
              <span className="px-4 text-center text-xs text-cream-muted">{hub.rankedLocked}</span>
            </div>
          </div>
        </Tilt3D>
      </section>

      <Dialog
        open={openMode === "quick"}
        artImage={quickArt}
        title={t.quickMatch.title}
        description={t.quickMatch.desc}
        onClose={() => setOpenMode(null)}
      >
        <div className="space-y-5">
          <NicknameField id="nickname-quick" value={nickname} onChange={handleNicknameChange} />

          <fieldset>
            <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
              {t.quickMatch.sizeLabel}
            </legend>
            <div className="flex justify-center gap-2">
              {PLAYER_COUNTS.map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={quickSize === size}
                  onClick={() => setQuickSize(size)}
                  className={`${COUNT_BUTTON_CLASS} ${quickSize === size ? CHOICE_ACTIVE_CLASS : CHOICE_IDLE_CLASS}`}
                >
                  {size}
                </button>
              ))}
            </div>
          </fieldset>

          <SkillsToggle on={quickSkills} onChange={setQuickSkills} hint={t.quickMatch.skillsHint} />

          <GiltButton
            type="button"
            disabled={!hasNickname}
            onClick={() => handleQuickMatch(quickSize)}
            className={PRIMARY_BUTTON_CLASS}
          >
            {t.playNow}
          </GiltButton>
        </div>
      </Dialog>

      <Dialog
        open={openMode === "bot"}
        artImage={botArt}
        title={t.vsBot.title}
        description={t.vsBot.desc}
        onClose={() => setOpenMode(null)}
      >
        <div className="space-y-5">
          <NicknameField id="nickname-bot" value={nickname} onChange={handleNicknameChange} />

          <fieldset className="space-y-2">
            <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
              {t.vsBot.levelLabel}
            </legend>
            {/* Difficulty ladder: the higher the level, the "hotter" its background. */}
            <div className="grid grid-cols-5 gap-1.5">
              {BOT_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={botLevel === level}
                  onClick={() => setBotLevel(level)}
                  className={`relative rounded-xl py-2.5 font-display text-sm font-bold transition-all ${
                    botLevel === level ? `-translate-y-0.5 ${CHOICE_ACTIVE_CLASS}` : CHOICE_IDLE_CLASS
                  }`}
                  style={
                    botLevel === level
                      ? undefined
                      : {
                          backgroundColor: `rgba(${120 + level * 10}, ${90 - level * 6}, ${60 - level * 4}, ${0.05 + level * 0.03})`,
                        }
                  }
                >
                  {level}
                  {[1, 3, 5, 7, 10].includes(level) && (
                    <span aria-hidden className="absolute right-1 top-0.5 text-[0.6rem] text-gold">
                      ★
                    </span>
                  )}
                </button>
              ))}
            </div>
            <p className="text-center text-xs text-cream-muted">{t.vsBot.levelHint}</p>
            <p className="text-center text-xs text-cream-muted">★ {t.vsBot.questHint}</p>
          </fieldset>

          <SkillsToggle on={botSkills} onChange={setBotSkills} hint={t.vsBot.skillsHint} />

          <GiltButton
            type="button"
            disabled={!hasNickname}
            onClick={() => handleVsBot(botLevel)}
            className={PRIMARY_BUTTON_CLASS}
          >
            {t.playNow}
          </GiltButton>
        </div>
      </Dialog>

      {/* With Friends: one dialog, three tabs - create a room, join one by
          code, or pick one out of the open-room list. */}
      <Dialog
        open={openMode === "friends"}
        artImage={friendsArt}
        title={hub.withFriends}
        description={t.createRoom.desc}
        onClose={() => setOpenMode(null)}
      >
        <div className="space-y-4">
          <NicknameField id="nickname-friends" value={nickname} onChange={handleNicknameChange} />

          {/* A segmented control, deliberately NOT role="tablist"/"tab": that
              pattern owes the user arrow-key navigation and a roving tabindex,
              and aria-pressed buttons (the same idiom as the player-count and
              bot-level rows) are honest about what these actually are. */}
          <div className="flex gap-1 rounded-full bg-hall-deep p-1">
            {friendsTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={friendsTab === tab.id}
                onClick={() => setFriendsTab(tab.id)}
                className={`flex-1 rounded-full px-2 py-1.5 font-display text-xs font-semibold transition-colors ${
                  friendsTab === tab.id ? "bg-arctic text-cream" : "text-cream-muted hover:text-cream"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {friendsTab === "create" && (
            <form onSubmit={handleCreateRoom} className="space-y-5">
              <fieldset>
                <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
                  {t.createRoom.targetPlayersLabel}
                </legend>
                <div className="flex justify-center gap-2">
                  {PLAYER_COUNTS.map((size) => (
                    <button
                      key={size}
                      type="button"
                      aria-pressed={createSize === size}
                      onClick={() => setCreateSize(size)}
                      className={`${COUNT_BUTTON_CLASS} ${
                        createSize === size ? CHOICE_ACTIVE_CLASS : CHOICE_IDLE_CLASS
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <fieldset className="space-y-1">
                  <legend className="text-xs uppercase tracking-wide text-cream-muted">{t.createRoom.modeLabel}</legend>
                  <label className="flex items-center gap-2 text-sm text-cream">
                    <input
                      type="radio"
                      name="createMode"
                      checked={createMode === "casual"}
                      onChange={() => setCreateMode("casual")}
                      className="accent-arctic"
                    />
                    {t.createRoom.modeCasual}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-cream">
                    <input
                      type="radio"
                      name="createMode"
                      checked={createMode === "standard"}
                      onChange={() => setCreateMode("standard")}
                      className="accent-arctic"
                    />
                    {t.createRoom.modeStandard}
                  </label>
                  {createMode === "standard" && <p className="text-xs text-gold">{t.createRoom.modeStandardHint}</p>}
                </fieldset>

                <fieldset className="space-y-1">
                  <legend className="text-xs uppercase tracking-wide text-cream-muted">
                    {t.createRoom.visibilityLabel}
                  </legend>
                  <label className="flex items-center gap-2 text-sm text-cream">
                    <input
                      type="radio"
                      name="createVisibility"
                      checked={!createPublic}
                      onChange={() => setCreatePublic(false)}
                      className="accent-arctic"
                    />
                    {t.createRoom.visibilityPrivate}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-cream">
                    <input
                      type="radio"
                      name="createVisibility"
                      checked={createPublic}
                      onChange={() => setCreatePublic(true)}
                      className="accent-arctic"
                    />
                    {t.createRoom.visibilityPublic}
                  </label>
                </fieldset>
              </div>

              <GiltButton type="submit" disabled={!hasNickname} className={PRIMARY_BUTTON_CLASS}>
                {t.createRoom.submit}
              </GiltButton>
            </form>
          )}

          {friendsTab === "join" && (
            <form onSubmit={handleJoinByCode} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="joinCode" className="block text-xs uppercase tracking-wide text-cream-muted">
                  {t.joinCodeLabel}
                </label>
                <input
                  id="joinCode"
                  name="joinCode"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value)}
                  // Room codes are 8 characters (server ROOM_CODE_LENGTH), never 0/1/I/O.
                  placeholder="ABCD2345"
                  /* A WELL like NicknameField's input: hall-deep ground, gold focus ring, no hairline (spec 2026-09-04 §1). */
                  className="w-full rounded-full bg-hall-deep px-4 py-2.5 font-mono text-sm uppercase tracking-widest text-cream placeholder:tracking-normal placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                />
              </div>

              <GiltButton type="submit" disabled={!hasNickname || !joinCode.trim()} className={PRIMARY_BUTTON_CLASS}>
                {t.joinRoom}
              </GiltButton>
            </form>
          )}

          {friendsTab === "browser" && (
            <div className="space-y-3">
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleRefreshRooms}
                  disabled={roomsLoading}
                  className="rounded-full bg-card-raised px-4 py-1 font-display text-xs font-semibold text-cream transition-colors hover:bg-arctic-deep disabled:opacity-40"
                >
                  {t.roomBrowser.refresh}
                </button>
              </div>

              {/* Calm, not alarming (spec 2026-09-04 §2): a list that could
                  not load is a muted note, not a red line. */}
              {roomsError && <p className="text-center text-xs text-cream-muted">{t.roomBrowser.error}</p>}
              {!roomsError && rooms === null && (
                <p className="text-center text-xs text-cream-muted">{t.roomBrowser.loading}</p>
              )}
              {!roomsError && rooms !== null && rooms.length === 0 && (
                <p className="text-center text-xs text-cream-muted">{t.roomBrowser.empty}</p>
              )}

              {rooms && rooms.length > 0 && (
                <ul className="max-h-72 space-y-1.5 overflow-y-auto">
                  {rooms.map((r) => (
                    <li
                      key={r.code}
                      className="flex items-center justify-between gap-2 rounded-xl bg-hall-deep px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-display font-bold text-cream">{r.hostNickname}</p>
                        <p className="text-xs text-cream-muted">
                          {r.playerCount}/{r.maxPlayers} ·{" "}
                          {r.mode === "standard" ? t.roomBrowser.modeStandard : t.roomBrowser.modeCasual}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!hasNickname}
                        onClick={() => handleJoinRoom(r.code)}
                        className="shrink-0 rounded-full bg-arctic px-4 py-1.5 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        {t.roomBrowser.join}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Dialog>
    </main>
  );
}

/**
 * Legacy-link guard in front of the hub: /play used to BE the live room, so
 * links shared before wave 1 (and any bookmark) carry a room-entry query.
 * Those are replaced (not pushed - the hub should not sit in the back stack)
 * onto /play/match with the query intact; see lib/playHub.ts. The hub itself
 * only mounts for a plain visit, so a forwarded link never opens the hub's
 * socket connection on its way through.
 */
function PlayHubRoute() {
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const legacy = legacyMatchQuery(searchParams);

  useEffect(() => {
    if (legacy) router.replace(legacy);
  }, [legacy, router]);

  if (legacy) {
    return (
      <main className="py-10">
        <p className="text-center text-sm text-cream-muted">{strings[locale].common.loading}</p>
      </main>
    );
  }

  return <PlayHub invite={searchParams.get("invite")} />;
}

export default function PlayHubPage() {
  const locale = useLocale();

  return (
    <Suspense
      fallback={
        <main className="py-10">
          <p className="text-center text-sm text-cream-muted">{strings[locale].common.loading}</p>
        </main>
      }
    >
      <PlayHubRoute />
    </Suspense>
  );
}
