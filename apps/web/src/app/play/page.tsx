"use client";

import { MAX_PLAYERS, MIN_PLAYERS } from "@thebingofi/engine";
import type { RoomSummary } from "@thebingofi/protocol";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { LuLock } from "react-icons/lu";

import Dialog from "@/components/Dialog";
import NicknameField from "@/components/NicknameField";
import { useLocale } from "@thebingofi/i18n/react";
import { useRoom } from "@/hooks/useRoom";
import { strings } from "@/i18n";
import { legacyMatchQuery } from "@/lib/playHub";
import { getStoredNickname, setStoredNickname } from "@/lib/storage";

/** Player-count choices for Quick Match / Create Room segmented buttons - CONCEPT.md §2b's "pick the player count (2–5)". */
const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
/** Bot difficulty ladder, 1 (near-random) to 10 (always optimal) - server's bot/bot.ts MIN_BOT_LEVEL/MAX_BOT_LEVEL, mirrored here since that module isn't exported to the client. */
const BOT_LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);
/** Room Browser auto-refresh interval (manual refresh button always available too). */
const ROOM_LIST_POLL_MS = 10_000;
/** Default bot difficulty - the middle of the "beat it, but not on the first try" band. */
const DEFAULT_BOT_LEVEL = 3;

/**
 * Mode cards: "mode select"-style art (see public/images/card). Quick Match
 * and VS Bot carry their title INSIDE the art, so their i18n label only names
 * them for assistive tech and the options dialog; With Friends reuses the
 * Create Room art (whose printed title names the tab it opens on). Ranked is
 * the exception: the blank-bannered card, so the hub prints the title itself.
 */
const QUICK_ART = "/images/card/vs-player.webp";
const BOT_ART = "/images/card/vs-bot.webp";
const FRIENDS_ART = "/images/card/create-room.webp";
const RANKED_ART = "/images/card/card-marketplace.webp";

/** Which options dialog is open; null = none. Ranked is absent on purpose - it is locked and opens nothing. */
type ModeId = "quick" | "bot" | "friends";
/** The three ways into a room with friends, picked by a segmented control inside one dialog. */
type FriendsTab = "create" | "join" | "browser";

/** The three cards that open an options dialog, in grid order. Ranked is not here: it is locked and opens nothing. */
const OPEN_CARDS = [
  { id: "quick", art: QUICK_ART },
  { id: "bot", art: BOT_ART },
  { id: "friends", art: FRIENDS_ART },
] as const satisfies readonly { readonly id: ModeId; readonly art: string }[];

const CARD_CLASS =
  "group relative aspect-[300/520] w-full transition-all duration-300 hover:-translate-y-1.5 hover:scale-[1.03] hover:drop-shadow-[0_0_26px_rgba(120,190,255,0.45)]";

const PRIMARY_BUTTON_CLASS =
  "w-full rounded-full bg-glacier-deep py-3 font-display text-lg font-bold uppercase tracking-wide text-frost shadow-lg shadow-glacier-deep/40 transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30";

const COUNT_BUTTON_CLASS = "size-11 rounded-full font-display text-base font-bold transition-all";

/** Mount-state never changes after hydrate, so there is nothing that needs subscribing (same trick as components/Dialog.tsx). */
const subscribeNoop = () => () => {};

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
 * has to live-poll while the player is still deciding.
 */
function PlayHub() {
  const locale = useLocale();
  const t = strings[locale].landing;
  const hub = strings[locale].playHub;
  const router = useRouter();
  const { listRooms } = useRoom();

  // Lazy initializer (not an effect): the stored nickname only exists in the
  // browser, so it is read once at first render rather than written into state
  // from an effect.
  const [nickname, setNickname] = useState(() => getStoredNickname());
  // ...but this page renders its nickname field in the PAGE BODY (the old
  // landing page only ever rendered one inside a portaled Dialog, which never
  // server-renders), so the first client render has to match server HTML that
  // was produced with no localStorage at all - otherwise NicknameField's
  // "enter a nickname first" hint is present on one side and absent on the
  // other, which is a hydration mismatch. useSyncExternalStore, not
  // setState-in-effect: the server snapshot is always false, the client
  // snapshot always true, and the real value swaps in right after hydration.
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const trimmedNickname = nickname.trim();
  const hasNickname = trimmedNickname.length > 0;

  const [openMode, setOpenMode] = useState<ModeId | null>(null);
  const [friendsTab, setFriendsTab] = useState<FriendsTab>("create");

  const [quickSize, setQuickSize] = useState<number>(MIN_PLAYERS);
  const [botLevel, setBotLevel] = useState<number>(DEFAULT_BOT_LEVEL);

  const [createSize, setCreateSize] = useState<number>(MAX_PLAYERS);
  const [createMode, setCreateMode] = useState<"casual" | "standard">("casual");
  const [createPublic, setCreatePublic] = useState(false);

  const [joinCode, setJoinCode] = useState("");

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

  function handleNicknameChange(value: string) {
    setNickname(value);
    setStoredNickname(value);
  }

  function goToMatch(query: string) {
    setStoredNickname(trimmedNickname);
    router.push(`/play/match${query}`);
  }

  function handleQuickMatch(size: number) {
    if (!hasNickname) return;
    goToMatch(`?quick=${size}`);
  }

  function handleVsBot(level: number) {
    if (!hasNickname) return;
    goToMatch(`?bot=${level}`);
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

  /** Card art carries its own title, so these only name the cards for assistive tech and the dialog headers. */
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
        <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-frost sm:text-3xl">
          {hub.title}
        </h1>
        <p className="text-xs text-frost/60">{hub.subtitle}</p>
      </header>

      {/* Nickname sits above the cards: it is needed by every mode, so it is
          asked for once here instead of four times. Each dialog repeats the
          field (same stored value) so a player who skipped it can still fill
          it in without closing the dialog. */}
      <div className="mx-auto w-full max-w-sm">
        <NicknameField id="nickname-hub" value={mounted ? nickname : ""} onChange={handleNicknameChange} />
      </div>

      <section
        aria-label={t.modePickerLabel}
        className="mx-auto grid w-full max-w-xs grid-cols-1 gap-4 sm:max-w-2xl sm:grid-cols-2"
      >
        {OPEN_CARDS.map((card) => (
          <button
            key={card.id}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={openMode === card.id}
            onClick={() => setOpenMode(card.id)}
            className={CARD_CLASS}
          >
            <Image
              src={card.art}
              alt={cardLabels[card.id]}
              fill
              sizes="(max-width: 640px) 80vw, 320px"
              className="object-contain"
            />
          </button>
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
        <div
          aria-disabled="true"
          className="relative aspect-[300/520] w-full"
          aria-label={`${hub.rankedTitle} - ${hub.rankedLocked}`}
        >
          <Image
            src={RANKED_ART}
            alt=""
            fill
            sizes="(max-width: 640px) 80vw, 320px"
            className="object-contain opacity-40 grayscale"
          />
          <div className="absolute inset-0 flex flex-col items-center justify-end gap-2 pb-[14%]">
            <span
              aria-hidden
              className="grid size-11 place-items-center rounded-full border border-white/15 bg-night/80 text-ice/70 backdrop-blur-sm"
            >
              <LuLock className="size-5" />
            </span>
            <span className="font-display text-xl font-bold uppercase tracking-wide text-ice/70">
              {hub.rankedTitle}
            </span>
            <span className="px-4 text-center text-xs text-ice/45">{hub.rankedLocked}</span>
          </div>
        </div>
      </section>

      <Dialog
        open={openMode === "quick"}
        artImage={QUICK_ART}
        title={t.quickMatch.title}
        description={t.quickMatch.desc}
        onClose={() => setOpenMode(null)}
      >
        <div className="space-y-5">
          <NicknameField id="nickname-quick" value={nickname} onChange={handleNicknameChange} />

          <fieldset>
            <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-ice/45">
              {t.quickMatch.sizeLabel}
            </legend>
            <div className="flex justify-center gap-2">
              {PLAYER_COUNTS.map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={quickSize === size}
                  onClick={() => setQuickSize(size)}
                  className={`${COUNT_BUTTON_CLASS} ${
                    quickSize === size
                      ? "bg-frost text-glacier-ink shadow-lg shadow-frost/20"
                      : "border border-white/15 text-ice hover:border-white/35 hover:text-frost"
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </fieldset>

          <button
            type="button"
            disabled={!hasNickname}
            onClick={() => handleQuickMatch(quickSize)}
            className={PRIMARY_BUTTON_CLASS}
          >
            {t.playNow}
          </button>
        </div>
      </Dialog>

      <Dialog
        open={openMode === "bot"}
        artImage={BOT_ART}
        title={t.vsBot.title}
        description={t.vsBot.desc}
        onClose={() => setOpenMode(null)}
      >
        <div className="space-y-5">
          <NicknameField id="nickname-bot" value={nickname} onChange={handleNicknameChange} />

          <fieldset className="space-y-2">
            <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-ice/45">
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
                    botLevel === level
                      ? "-translate-y-0.5 bg-frost text-glacier-ink shadow-lg shadow-frost/20"
                      : "border border-white/15 text-ice hover:border-white/35 hover:text-frost"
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
                    <span aria-hidden className="absolute right-1 top-0.5 text-[0.6rem] text-amber-300">
                      ★
                    </span>
                  )}
                </button>
              ))}
            </div>
            <p className="text-center text-xs text-ice/45">{t.vsBot.levelHint}</p>
            <p className="text-center text-xs text-ice/45">★ {t.vsBot.questHint}</p>
          </fieldset>

          <button
            type="button"
            disabled={!hasNickname}
            onClick={() => handleVsBot(botLevel)}
            className={PRIMARY_BUTTON_CLASS}
          >
            {t.playNow}
          </button>
        </div>
      </Dialog>

      {/* With Friends: one dialog, three tabs - create a room, join one by
          code, or pick one out of the open-room list. */}
      <Dialog
        open={openMode === "friends"}
        artImage={FRIENDS_ART}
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
          <div className="flex gap-1 rounded-full border border-white/12 p-1">
            {friendsTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={friendsTab === tab.id}
                onClick={() => setFriendsTab(tab.id)}
                className={`flex-1 rounded-full px-2 py-1.5 font-display text-xs font-semibold transition-colors ${
                  friendsTab === tab.id ? "bg-frost text-glacier-ink" : "text-ice/60 hover:text-frost"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {friendsTab === "create" && (
            <form onSubmit={handleCreateRoom} className="space-y-5">
              <fieldset>
                <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-ice/45">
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
                        createSize === size
                          ? "bg-frost text-glacier-ink shadow-lg shadow-frost/20"
                          : "border border-white/15 text-ice hover:border-white/35 hover:text-frost"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <fieldset className="space-y-1">
                  <legend className="text-xs uppercase tracking-wide text-ice/45">{t.createRoom.modeLabel}</legend>
                  <label className="flex items-center gap-2 text-sm text-frost/80">
                    <input
                      type="radio"
                      name="createMode"
                      checked={createMode === "casual"}
                      onChange={() => setCreateMode("casual")}
                      className="accent-glacier"
                    />
                    {t.createRoom.modeCasual}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-frost/80">
                    <input
                      type="radio"
                      name="createMode"
                      checked={createMode === "standard"}
                      onChange={() => setCreateMode("standard")}
                      className="accent-glacier"
                    />
                    {t.createRoom.modeStandard}
                  </label>
                  {createMode === "standard" && (
                    <p className="text-xs text-amber-200">{t.createRoom.modeStandardHint}</p>
                  )}
                </fieldset>

                <fieldset className="space-y-1">
                  <legend className="text-xs uppercase tracking-wide text-ice/45">
                    {t.createRoom.visibilityLabel}
                  </legend>
                  <label className="flex items-center gap-2 text-sm text-frost/80">
                    <input
                      type="radio"
                      name="createVisibility"
                      checked={!createPublic}
                      onChange={() => setCreatePublic(false)}
                      className="accent-glacier"
                    />
                    {t.createRoom.visibilityPrivate}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-frost/80">
                    <input
                      type="radio"
                      name="createVisibility"
                      checked={createPublic}
                      onChange={() => setCreatePublic(true)}
                      className="accent-glacier"
                    />
                    {t.createRoom.visibilityPublic}
                  </label>
                </fieldset>
              </div>

              <button type="submit" disabled={!hasNickname} className={PRIMARY_BUTTON_CLASS}>
                {t.createRoom.submit}
              </button>
            </form>
          )}

          {friendsTab === "join" && (
            <form onSubmit={handleJoinByCode} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="joinCode" className="block text-xs uppercase tracking-wide text-ice/45">
                  {t.joinCodeLabel}
                </label>
                <input
                  id="joinCode"
                  name="joinCode"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value)}
                  placeholder="ABC123"
                  className="w-full rounded-full border border-white/15 bg-night/60 px-4 py-2.5 font-mono text-sm uppercase tracking-widest text-frost placeholder:tracking-normal placeholder:text-ice/30 focus:border-white/35 focus:outline-none"
                />
              </div>

              <button type="submit" disabled={!hasNickname || !joinCode.trim()} className={PRIMARY_BUTTON_CLASS}>
                {t.joinRoom}
              </button>
            </form>
          )}

          {friendsTab === "browser" && (
            <div className="space-y-3">
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleRefreshRooms}
                  disabled={roomsLoading}
                  className="rounded-full border border-white/15 px-4 py-1 font-display text-xs font-semibold text-ice transition-colors hover:border-white/35 hover:text-frost disabled:opacity-40"
                >
                  {t.roomBrowser.refresh}
                </button>
              </div>

              {roomsError && <p className="text-center text-xs text-red-300">{t.roomBrowser.error}</p>}
              {!roomsError && rooms === null && (
                <p className="text-center text-xs text-ice/45">{t.roomBrowser.loading}</p>
              )}
              {!roomsError && rooms !== null && rooms.length === 0 && (
                <p className="text-center text-xs text-ice/45">{t.roomBrowser.empty}</p>
              )}

              {rooms && rooms.length > 0 && (
                <ul className="max-h-72 space-y-1.5 overflow-y-auto">
                  {rooms.map((r) => (
                    <li
                      key={r.code}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-night/60 px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-display font-bold text-frost">{r.hostNickname}</p>
                        <p className="text-xs text-ice/55">
                          {r.playerCount}/{r.maxPlayers} ·{" "}
                          {r.mode === "standard" ? t.roomBrowser.modeStandard : t.roomBrowser.modeCasual}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!hasNickname}
                        onClick={() => handleJoinRoom(r.code)}
                        className="shrink-0 rounded-full bg-glacier-deep px-4 py-1.5 font-display text-xs font-bold text-frost transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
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
        <p className="text-center text-sm text-ice/55">{strings[locale].common.loading}</p>
      </main>
    );
  }

  return <PlayHub />;
}

export default function PlayHubPage() {
  const locale = useLocale();

  return (
    <Suspense
      fallback={
        <main className="py-10">
          <p className="text-center text-sm text-ice/55">{strings[locale].common.loading}</p>
        </main>
      }
    >
      <PlayHubRoute />
    </Suspense>
  );
}
