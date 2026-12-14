import { brandVocabulary, modesVocabulary, skillEffectNames } from "@thebingofi/i18n";

/**
 * English UI copy - the base dictionary. Its shape (via `typeof en` in
 * ./index.ts) is the contract every other locale must satisfy, so add a key
 * here first and the parity test will tell you what Korean still owes.
 *
 * Copy that is shared with surfaces outside this app (skill names/effects,
 * the four mode cards, the product name and tagline) is composed from
 * @thebingofi/i18n's vocabulary rather than retyped, so a wording change lands
 * in one place. Anything screen-specific lives here.
 */

/**
 * The Skill Codex's per-skill entry shape (CLAUDE.md's Skill NFT detail
 * page). Cast once below on the whole `codex` object, rather than per array,
 * because `en`'s enclosing `as const` would otherwise narrow `howTo`/
 * `strengths` to fixed-length readonly tuples - but `AppDictionary`
 * (`Translated<typeof en>`, see ./index.ts) widens every array leaf to a
 * plain mutable `string[]`, which `ko`'s copy (typed `AppDictionary` itself)
 * naturally satisfies. This local type gives `en`'s codex data that same
 * widened shape directly, without touching the string content.
 */
type CodexEntry = { story: string; howTo: string[]; strengths: string[]; counter: string };
type CodexDictionary = {
  backToMarket: string;
  storyTitle: string;
  howToTitle: string;
  strengthsTitle: string;
  counterTitle: string;
  modesNote: string;
  notFoundTitle: string;
  notFoundBody: string;
  fallback: CodexEntry;
  entries: Readonly<Record<string, CodexEntry>>;
  /** The animated mini-match per skill (components/SkillSimulation.tsx, lib/skillSim.ts). */
  sim: {
    title: string;
    whenTitle: string;
    you: string;
    rival: string;
    replay: string;
    yourCard: string;
    played: string;
    called: string;
    rivalPlays: string;
    entries: Readonly<Record<string, Readonly<Partial<Record<"s1" | "s2" | "s3" | "s4", string>> & { when: string }>>>;
  };
};

export const en = {
  common: {
    loading: "Loading...",
    copy: "Copy",
    copied: "Copied",
    back: "Back to home",
    dismiss: "Dismiss",
    close: "Close",
  },
  /**
   * Match sound toggle (lib/sfx.ts). `on`/`off` name the CURRENT state (the
   * button is an indicator as much as a control, like nav.langToggle), while
   * `aria` says what pressing it does - the button itself carries
   * aria-pressed, so screen readers get the state from there.
   */
  film: {
    skip: "Skip",
  },
  sound: {
    on: "Sound on",
    off: "Sound off",
    aria: "Toggle sound",
  },
  /**
   * The game shell - components/shell/GameShell.tsx (desktop sidebar +
   * mobile tab bar) and components/shell/PlayerChip.tsx (the account chip
   * both of them pin). It absorbed the removed header's nav, wallet and
   * language copy: one chrome owner, one copy section.
   */
  shell: {
    navLabel: "Main navigation",
    home: "Home",
    play: "Play",
    quests: "Quests",
    market: "Market",
    /** Labels the /clubhouse route (née /plaza; the old path permanently redirects). */
    clubhouse: "Clubhouse",
    learn: "Learn",
    /** Shown instead of a nickname by a player who has not entered one yet. */
    guest: "Guest",
    /** `{level}` is replaced with the server-reported level (never a client guess). */
    level: "Lv {level}",
    accountMenu: "Account menu",
    myProfile: "My Profile",
    connect: "Connect Wallet",
    connecting: "Connecting...",
    disconnect: "Disconnect",
    /** Chip-menu entry: recover the account linked to the CONNECTED wallet (`wallet:login`) - rendered only while the probe says one exists and the active session is still a guest (components/SessionProvider.tsx). */
    signInWithWallet: "Sign in with wallet",
    notInstalled: "No wallet extension detected (install MetaMask or similar)",
    switchNetwork: "Switch to GIWA Sepolia",
    switching: "Switching network...",
    // langToggle/langFlag = the language CURRENTLY active (an indicator, not a
    // target). What clicking does is spelled out by langSwitch in aria-label/title
    // - and it names the other language IN that language first, so a Korean
    // speaker stuck on the English build can still find the switch.
    langToggle: "EN",
    langFlag: "🇬🇧",
    langSwitch: "한국어로 전환 (Switch to Korean)",
    /** Names the icon-only locale button at the bottom of the desktop rail; `langSwitch` is its tooltip. */
    language: "Language",
    followX: "TheBingoFi on X",
    // Right rail modules (components/shell/RightRail.tsx). `leaderboard`
    // deliberately reads shorter than `home.leaderboard` ("Daily
    // leaderboard"): the rail's micro-labels sit in a 18rem column.
    leaderboard: "Today's top",
    clubhouseLatest: "Latest posts",
    /** Footer link on every rail module, to the surface it is a peek at. */
    viewAll: "View all",
  },
  /**
   * The Home dashboard (app/page.tsx + components/home/*): the launcher's
   * front page - who you are, one dominant PLAY card, and a peek at the
   * daily challenge, quests, owned skills and the daily leaderboard. Every
   * mode-picking word lives in `landing`/`playHub` instead: Home never picks
   * a mode, it links to /play.
   */
  points: {
    title: "Bingo Points",
    rank: "#{rank} this season",
    today: "{earned}/{cap} BP today",
    linkWallet: "Link a wallet to earn Bingo Points. Guest play still earns XP and levels.",
    disclaimer: "Bingo Points are an in-game score. They have no cash value and can't be traded.",
    leaderboardTitle: "Season leaderboard",
  },
  announcement: {
    close: "Close announcement",
  },
  home: {
    // Home's greeting row (app/page.tsx): one of the three is picked from
    // the player's LOCAL hour by lib/greeting.ts's `greetingKeyFor`.
    // `{name}` is the stored nickname, or `shell.guest` for a guest who has
    // not picked one yet.
    greetingMorning: "Good morning, {name}",
    greetingAfternoon: "Good afternoon, {name}",
    greetingEvening: "Good evening, {name}",
    /** The line under the greeting - what the dashboard below it is for. */
    greetingSub: "Here's what's worth doing right now",
    seasonPoints: "Bingo Points",
    record: "Record",
    /** Wins and matches played, straight off GET /progression - never a computed win rate. */
    recordValue: "W {wins} · P {played}",
    playCta: "Jump into a match",
    daily: "Daily Challenge",
    dailyDone: "Played today",
    dailyTodo: "Not played yet",
    /** `{n}` consecutive days finished, counted by THIS browser (see lib/homeDashboard.ts). */
    freeToPlay: "Free to play",
    // The PLAY card's big display word (components/home/DashboardCards.tsx).
    playTitle: "PLAY",
    goToMarket: "Go to Market",
    viewLeaderboard: "View leaderboard",
    dailyStreak: "{n}-day streak",
    quests: "Quests",
    questsEmpty: "Nothing left to chase right now",
    skills: "Your skills",
    skillsEmpty: "No skills yet - the Market has them",
    linkWalletNudge: "Link a wallet for skills and Bingo Points",
    /**
     * The nickname prompt on Home's banner. Home picks no mode, so it cannot
     * reuse `landing.nicknameRequiredHint` ("...to pick a game mode") - the
     * reason a nickname is needed here is that every match asks for one.
     */
    nicknameHint: "Pick a nickname first - every match needs one",
    leaderboard: "Daily leaderboard",
    /** Compact per-card failure line - one card failing never blanks the others. */
    cardError: "Could not load this",
  },
  landing: {
    title: brandVocabulary.en.productName,
    nicknameLabel: "Nickname",
    nicknameRequiredHint: "Enter a nickname first to pick a game mode",
    nicknamePlaceholder: "Your nickname",
    joinCodeLabel: "Room Code",
    joinRoom: "Join",
    /** Primary action under the selected mode card. */
    playNow: "Play Now",
    /** a11y label for the row of mode cards (radiogroup). */
    modePickerLabel: "Pick a game mode",
    /** Quick Match (VS Player) card - docs/gameplay.mdx. */
    quickMatch: {
      ...modesVocabulary.en.quickMatch,
      sizeLabel: "Player count",
      skillsLabel: "Skills",
      skillsOff: "Off",
      skillsOn: "On",
      skillsHint: "Matched only with players who also turned skills on. Link a wallet during the draft to bring yours.",
    },
    /** Room Browser card (room:list). */
    roomBrowser: {
      ...modesVocabulary.en.roomBrowser,
      refresh: "Refresh",
      loading: "Loading rooms...",
      error: "Failed to load room list",
      empty: "No open rooms yet. Create one or try Quick Match.",
      join: "Join",
      modeCasual: "Casual",
      modeStandard: "Standard",
    },
    /** Manual "Create Room" card (room:create with maxPlayers/isPublic). */
    createRoom: {
      ...modesVocabulary.en.createRoom,
      targetPlayersLabel: "Target players",
      modeLabel: "Room Mode",
      modeCasual: "Casual (no skills)",
      modeStandard: "Standard (uses skill NFTs)",
      modeStandardHint: "Needs a linked wallet to set a loadout. You can still play without one, no skills.",
      visibilityLabel: "Visibility",
      visibilityPublic: "Public (shown in Open Rooms)",
      visibilityPrivate: "Private (code only)",
      submit: "Create Room",
    },
    /** VS Bot card (room:createBot). */
    vsBot: {
      ...modesVocabulary.en.vsBot,
      levelLabel: "Bot Level",
      levelHint: "Lv1 easygoing → Lv10 brutal",
      skillsHint:
        "From Lv4 the bot brings a skill, from Lv8 also a Nullify. Link a wallet during the draft to bring yours.",
      questHint: "Beat Lv1/3/5/7/10 for seasonal quest rewards",
    },
  },
  /**
   * The Play hub (app/play/page.tsx): the one screen that picks HOW to get
   * into a match. Only hub-specific copy lives here - the four modes' own
   * titles/descriptions and every option label are reused from `landing`
   * above, so a wording change still lands in one place.
   */
  playHub: {
    title: "Choose your game",
    subtitle: "Pick a mode and jump in.",
    rankedTitle: "Ranked",
    /** The Ranked card is deliberately locked: ranked play does not exist yet, so the card never navigates. */
    rankedLocked: "Coming soon",
    withFriends: "With Friends",
    createTab: "Create room",
    joinTab: "Join with code",
    browserTab: "Open rooms",
  },
  play: {
    title: "Room",
    connecting: "Connecting to room...",
    // Entering failed (bad code, full room, ...): the way out, instead of a "Connecting" that never ends.
    backToPlay: "Back to Play",
    // A seat the player still held won over the mode they picked (app/play/match/page.tsx).
    resumedNotice: "You were still in a match, so you're back in it. Leave it to start a new one.",
    leaveMatch: "Leave match",
    leaveConfirm: {
      title: "Leave this match?",
      forfeit: "The match is on: leaving forfeits it, and it counts as a loss.",
      draft: "The match hasn't started yet, so leaving doesn't count as a loss.",
      stay: "Stay",
      leave: "Leave match",
    },
    leaveRoom: "Leave",
    roomCodeLabel: "Room Code",
    // Template for lib/playerName.ts's displayName(): {level} is replaced with
    // LobbyPlayerView/MatchPlayerPublicView's `botLevel` (1-10). Renders instead
    // of the server's raw nickname wherever a bot's name is shown.
    botLabel: "Bot Lv{level}",
    lobby: {
      title: "Lobby",
      playersTitle: "Players",
      host: "Host",
      connected: "Connected",
      disconnected: "Disconnected",
      submitted: "Board ready",
      waiting: "Drafting board",
      startDraft: "Start Draft",
      needMorePlayers: "Need at least 2 players to start the draft",
      // What a guest in a friends' room sees instead of the host's Start Draft button.
      waitingForHost: "Waiting for {name} to start the draft",
      loadoutTitle: "Your Loadout",
      walletLabel: "Wallet",
      walletNotLinked: "Wallet not linked",
      loadoutLabel: "Skills",
      loadoutNote:
        "No loadout? You can still play, just without skills. An opponent's card number (Nullify aside) is theirs until they play the card, so you can't call it.",
      linkWallet: "Link Wallet to Room",
      linkWalletPending: "Linking wallet...",
      walletLinked: "Wallet linked",
      connectFirst: "Connect a wallet, then link it to this room to bring your skills.",
      loadoutPickerTitle: "Pick Loadout (max 2)",
      loadoutSaved: "Equipped",
      loadoutNoneOwned: "You don't own any skill NFTs yet. Buy some on the Marketplace, or play without skills.",
      loadoutCatalogLoading: "Loading skill catalog...",
      loadoutCatalogError: "Failed to load skill catalog",
      loadoutOwnershipLoading: "Checking which skills you own...",
      loadoutOwnershipError: "Couldn't check which skill NFTs you own.",
      loadoutRetry: "Retry",
      loadoutPlayersTitle: "Everyone's Loadout",
      loadoutNone: "no skills",
      roomCodeCopy: "Copy Code",
      roomCodeCopied: "Code copied",
      inviteCopy: "Copy Invite Link",
      inviteCopied: "Link copied",
      // `{count}`/`{max}` templates (see play.botLabel): a count and its
      // counter word are one string per locale, never a number and a suffix
      // glued together with a space in JSX - Korean writes "3/5명", no space.
      playersCount: "{count}/{max} players",
      visibilityPublic: "Public",
      visibilityPrivate: "Private",
      waitingForPlayers: "Waiting for players",
      autoStartNote: "match starts automatically once full",
      slowFill: "Taking a while to fill up. Keep waiting, or:",
      slowFillBot: "Play VS Bot now",
      slowFillSmaller: "Find a 2-player match",
      botBadge: "BOT",
    },
    draft: {
      title: "Arrange Board",
      instructions: "Click two cells or drag & drop to swap their positions.",
      shuffle: "Shuffle",
      lockBoard: "Lock Board",
      locked: "Board locked, waiting for other players...",
      autoArrange: "Auto-arranged in {seconds}s",
      skinLabel: "Skin",
    },
    match: {
      title: "Playing",
      calledNumbers: "Called Numbers",
      noCallsYet: "No numbers called yet",
      yourTurn: "Your turn, pick a number",
      waitingTurn: "Waiting for other players",
      callNumber: "Call Number",
      callHint: "Your turn. Click an unmarked number on your board to call it.",
      lockedCell: "Taken by a Ghost Call: nobody can call this number.",
      reservedCell: "On an opponent's skill card: only they can use this number.",
      playersTitle: "Players",
      lines: "Lines",
      skinLabel: "Skin",
      secondsLeft: "{seconds}s",
      forfeited: "Out",
    },
    result: {
      title: "Finished",
      winner: "Winner",
      noWinner: "No winner",
      victory: "Victory",
      defeat: "Defeat",
      // The forfeit line under the headline depends on who is looking (lib/resultReason.ts).
      reasonForfeitWon: "Won by forfeit",
      reasonForfeitLost: "Lost by forfeit",
      reasonForfeit: "Ended by forfeit",
      tieLost: "You hit BINGO on the same call. Ties go to whoever made the call, then turn order.",
      playAgain: "Play Again",
      shareToPlaza: "Share to Clubhouse",
      sharingToPlaza: "Sharing...",
      shareToPlazaError: "Failed to share to Clubhouse",
      shareText: "Just played a round of BINGO on TheBingoFi!",
    },
    quests: {
      title: "Quests Completed",
      empty: "No quests completed this session yet",
    },
    skills: {
      title: "Skills",
      yourSkills: "Your Skills",
      use: "Use",
      // Count forms: lib/plural.ts picks `one` or `other` for the count.
      chargesLeft: { one: "{count} charge left", other: "{count} charges left" },
      // Shown on a hand card with no charges left, where the charge pips
      // would otherwise be (components/match/SkillHand.tsx).
      spent: "Spent",
      selectPrompt: {
        CELL_SWAP: "Pick the cell your card's number moves to",
      },
      cancelSelection: "Cancel",
      pendingLabel: "Awaiting a Nullify decision",
      nullify: "Nullify",
      pass: "Pass",
      historyTitle: "Skill History",
      wasNullified: "Nullified",
      wasResolved: "resolved",
      effectNames: skillEffectNames.en,
      // The line under a played card on the board (components/match/SkillCastCard.tsx).
      castEffects: {
        WILD_DAUB: "{who} marks their card's number without a call!",
        DOUBLE_CALL: "{who} calls their card's number and keeps the turn!",
        GHOST_CALL: "{who} takes their card's number: only their board, and nobody can call it now!",
        CELL_SWAP: "{who} moves their card's number on their board!",
      },
      castNullified: "Nullified! The skill is cancelled.",
    },
  },
  daily: {
    challenge: {
      dare: "{name} got BINGO on Daily #{n} in {calls} calls ({score} pts). Can you beat it?",
      won: "You beat {name}! Their {score} pts in {calls} calls didn't stand a chance.",
      lost: "{name} wins this one with {score} pts in {calls} calls. Send them your own link, or take them on again tomorrow!",
      tied: "Dead heat with {name}: {score} pts in {calls} calls each.",
      own: "This is your own result: {score} pts in {calls} calls. Send the link to friends and see who can beat it.",
      otherDay: "That was Daily #{n}; today's numbers are new (#{today}), so it's a fresh race.",
    },
    /** PageHeader micro-label: the context above the title (components/shell/PageHeader.tsx). */
    headerLabel: "Solo play",
    title: "Daily Challenge",
    subtitle: "One puzzle a day, the same for every player. One attempt: your first score is final.",
    challengeNumber: "Challenge",
    nicknameLabel: "Nickname",
    play: "Play",
    // The rules panel beside the board (app/daily/page.tsx).
    howTitle: "How it works",
    step1Title: "Arrange your board",
    step1Body: "Put the numbers 1-25 wherever you like. Tap two cells to swap them, or shuffle.",
    step2Title: "Today's draw is called",
    step2Body: "Press Play and the day's secret call order, the same for everyone, marks your board.",
    step3Title: "Race to 5 lines",
    step3Body: "The draw stops at your 5th line. Fewer calls, higher score: (26 - calls) x 100.",
    nameLabel: "Your name on the leaderboard",
    oneAttempt: "One attempt per day. Your first result is final.",
    // Live counter while the result replays on the board: {k} of {n} calls.
    calling: "Call {k} of {n}",
    bingoIn: "BINGO in {n} calls",
    yourRank: "Today's rank",
    result: {
      title: "Result",
      score: "Score",
      callsToBingo: "Calls to Bingo",
      // Result card meant to be screenshotted / shared.
      shareHint: "Screenshot this card, or share it with the buttons below.",
      challengeFriend: "Challenge a friend",
      challengeCopied: "Challenge link copied",
      shareX: "Share on X",
      shareTelegram: "Telegram",
      copyText: "Copy text",
      // Shown over the card when the server returned the day's first (and only scored) play.
      alreadyPlayed: "You already played today's challenge - here is the result that counts.",
      // Template for lib/dailyShare.ts's buildShareCard(): {n} and {calls}
      // are replaced with the challenge number and callsToBingo.
      shareHeadline: "TheBingoFi #{n} — 5 lines in {calls} calls",
    },
    leaderboard: {
      title: "Leaderboard",
      rank: "#",
      nickname: "Nickname",
      score: "Score",
      callsToBingo: "Calls",
      empty: "No scores today yet",
      you: "You",
    },
  },
  learn: {
    eyebrow: "How to play",
    title: "Learn TheBingoFi",
    subtitle:
      "Bingo where you decide: you place your own numbers and you choose what gets called. Two minutes and you're ready.",
    demoTitle: "Watch a match",
    demoBody:
      "Two players, two hidden boards. On each turn one player calls a number, and it is marked on every board. Each player calls what builds their own lines. Who finishes five first?",
    you: "You",
    rival: "Rival",
    calls: "{name} called {n}",
    ready: "Ready. You call first.",
    youWin: "BINGO! You finished 5 lines first.",
    rivalWin: "BINGO! Your rival finished 5 lines first.",
    replay: "Replay",
    stepsTitle: "The rules",
    steps: {
      arrange: {
        title: "Arrange your board",
        body: "Place the numbers 1 to 25 on your 5×5 board however you like. Nobody sees it but you.",
      },
      call: {
        title: "Take turns calling",
        body: "On your turn, call any number not called yet. It gets marked on every player's board, yours and theirs.",
      },
      lines: {
        title: "Make lines",
        body: "A full row, column or diagonal is a line. Each line lights one letter of B-I-N-G-O.",
      },
      win: { title: "Five lines wins", body: "The first player to complete 5 lines shouts BINGO and wins the match." },
    },
    linesTitle: "12 ways to make a line",
    linesBody: "5 rows, 5 columns and 2 diagonals. The centre cell sits on 4 lines, the most of any cell.",
    rows: "Rows",
    columns: "Columns",
    diagonals: "Diagonals",
    tipsTitle: "Winning moves",
    tips: {
      share: "Put numbers that share lines close together: a diagonal cell sits on 3 lines, the centre on 4.",
      own: "Call numbers that finish YOUR lines. Every call also helps your rivals, so pick the ones that help you most.",
      watch: "Watch the called numbers: if a rival needs one more, think twice before calling it.",
      secret: "Your board is secret, so spread your lines out and keep rivals guessing.",
    },
    skillsTitle: "Skills",
    skillsBody:
      "Skills are on in Standard rooms, and in VS Bot and Quick Match with Skills On. Bring up to 2, usually 1 charge each, and play them on your turn before you call: a skill never ends your turn, and both can go down in the same turn. Each card has a number that belongs to you until you play the card, so rivals can't call it (Nullify's stays open). Casual has no skills, so pure strategy decides.",
    skills: {
      WILD_DAUB: "The number on the card is marked on your board right away.",
      DOUBLE_CALL: "Calls the card's number for everyone, then you still make your normal call.",
      GHOST_CALL: "The card's number marks only your board, and nobody can call it after that.",
      CELL_SWAP: "Moves the card's number to any cell you pick on your board.",
      NULLIFY: "Cancels a rival's skill and marks the card's number on your board.",
    },
    modesTitle: "Ways to play",
    modes: {
      quick: { title: "Quick Match", body: "Jump into a room with other players right away." },
      bot: { title: "VS Bot", body: "Practise against 10 bot levels, from gentle to ruthless." },
      friends: { title: "With Friends", body: "Create a room and share its code or invite link." },
      daily: {
        title: "Daily Challenge",
        body: "One board a day, the same calls for everyone. How fast can you BINGO?",
      },
    },
    rewardsTitle: "What you earn",
    rewardsBody:
      "XP and levels, quests, and season Bingo Points on the leaderboard (with a linked wallet). No betting, ever: nobody loses anything when you win.",
    cta: "Play now",
    communityTitle: "Join the community",
    communityBody: "Follow TheBingoFi on X for updates, events and Daily highlights.",
    communityCta: "Follow on X",
  },
  quests: {
    title: "Quests",
    loading: "Loading quests...",
    noPlayerYet: "Play a match to start tracking your quest progress.",
    table: {
      reward: "XP",
      progress: "Progress",
    },
    // Group labels per quest window (the window data itself comes from the server).
    windowDaily: "Daily",
    windowWeekly: "Weekly",
    windowSeason: "Season",
    done: "Done",
    // "System window" style panel (see components/QuestList.tsx).
    panelTitle: "Quest Info",
    intro: "[Today's quests have arrived.]",
    warning: "Daily quests reset at midnight UTC. Unfinished progress is lost.",
    invite: {
      title: "Invite friends",
      body: "Share your link. When a friend joins with it, plays for at least a day and finishes 3 matches against regular players or Bot Lv5+, it counts for the Refer a friend quest.",
      copy: "Copy link",
      copied: "Link copied",
      share: "Share",
      shareText: "Play TheBingoFi with me, strategic multiplayer bingo:",
      joined: "{n} joined",
      qualified: "{n} counted",
      needAccount: "Your invite link appears here once you're connected.",
    },
  },
  market: {
    title: "Marketplace",
    subtitle: "Buy Skill NFTs: in-match actions with their own board art, not pay-to-win.",
    creditSoon:
      "Coming soon: Credit, to buy skills without holding ETH. Credit is only ever spent on items, never wagered.",
    heroTitle: "Collect skill, not luck",
    heroCta: "Browse collection",
    spotlightLabel: "Spotlight",
    spotlightNote: "The tightest supply in the catalog.",
    catalogTitle: "Skill Collection",
    viewDetails: "View details",
    detailsTitle: "Skill details",
    viewOnExplorer: "View contract on explorer",
    connectPrompt: "Connect a wallet to buy. The catalog is viewable without one.",
    /** The in-app test-ETH faucet card (components/FaucetCard.tsx). `{amount}` is the drip in ETH. */
    faucet: {
      title: "Free test ETH",
      body: "Skills are paid in GIWA Sepolia test ETH, which has no money value. Claim some here for gas and your first skill.",
      claim: "Claim {amount} ETH",
      claiming: "Sending...",
      sent: "Sent {amount} ETH to your wallet. It arrives in a few seconds.",
      viewTx: "View transaction",
      status: {
        disabled: "The in-app faucet is off right now. Use the GIWA faucet instead.",
        linkWallet: "Link your wallet to your account first. Open the wallet menu at the top.",
        playFirst: "Finish one match first (VS Bot counts), then claim here.",
        cooldown: "You already claimed. Next claim: {time}.",
        empty: "The faucet is resting for today. Use the GIWA faucet instead.",
        funded: "Your wallet already has enough test ETH.",
      },
      external: "GIWA faucet",
    },
    loading: "Loading catalog...",
    error: "Failed to load marketplace data",
    empty: "No skills listed yet",
    basePrice: "Base price",
    stock: "Stock",
    yourBalance: "You own",
    amountLabel: "Amount",
    buy: "Buy",
    buying: "Waiting for wallet...",
    confirming: "Waiting for tx confirmation...",
    buySuccess: "Purchase successful",
    buyError: "Purchase failed",
    /** Keyed by lib/buyError.ts's BuyErrorKind. */
    buyErrors: {
      rejected: "You cancelled the request in your wallet.",
      wrongChain: "Your wallet is on another network. Switch to GIWA Sepolia and try again.",
      insufficientFunds: "Not enough ETH on GIWA Sepolia to cover the price and gas.",
      soldOut: "Not enough stock left for that amount.",
      priceChanged: "The price went up before your purchase landed. Nothing was bought, please try again.",
      saleClosed: "This skill isn't on sale right now.",
      walletLimit: "You've reached the purchase limit for this skill.",
      expired: "The purchase took too long to confirm. Nothing was bought, please try again.",
      network: "Couldn't reach the GIWA network. Check your connection and try again.",
      unknown: "Something went wrong sending the transaction. Please try again.",
    },
    wrongNetworkPrompt: "Your wallet is on another network. Switch to GIWA Sepolia to buy.",
    viewTx: "View transaction",
    soldOut: "Sold out",
    inactive: "Not for sale",
    charges: "Charges/match",
    maxPerLoadout: "Max per loadout",
    refundNote:
      "Your wallet may show more than the price, in case it moves before your purchase lands. Any unused ETH is refunded in the same transaction.",
    tierCommon: "Common",
    tierUncommon: "Uncommon",
    tierRare: "Rare",
    tierSuperRare: "Super Rare",
    codex: {
      sim: {
        title: "See it in a match",
        whenTitle: "Best moment to use it",
        you: "Your board",
        rival: "Rival's board",
        replay: "Replay",
        yourCard: "Your card",
        played: "Played!",
        called: "Called so far",
        rivalPlays: "Rival plays",
        entries: {
          WILD_DAUB: {
            s1: "Your second row waits on 7, the number on your Wild Daub card.",
            s2: "Play Wild Daub.",
            s3: "7 is marked without a call. Line complete!",
            when: "When 7 is the cell blocking a line: build your board around your card's number in the draft.",
          },
          DOUBLE_CALL: {
            s1: "Your bottom row waits on 22, your top row on 3.",
            s2: "Play Double Call: 22 is called for everyone.",
            s3: "22 lands. The bottom row is done, and it's still your turn.",
            s4: "Your normal call: 3. Two lines in one turn!",
            when: "When 22 finishes a line for you and less for your rivals: it marks every board.",
          },
          GHOST_CALL: {
            s1: "You both wait on 13. A normal call would finish your rival's line too.",
            s2: "Play Ghost Call: 13 is yours.",
            s3: "13 marks only YOUR board and nobody can call it now. Their line stays open for good.",
            when: "When 13 helps you and a rival: a normal call would finish their line too, so take it for yourself.",
          },
          CELL_SWAP: {
            s1: "Your top row waits on 3, while 12 is already called but stranded below.",
            s2: "Play Cell Swap and tap the empty cell in the row.",
            s3: "12 moves there: the row is complete!",
            when: "Once 12 is called: move it into whichever line it finishes.",
          },
          NULLIFY: {
            s1: "Your rival's top row waits on their Wild Daub number.",
            s2: "They play Wild Daub. The Nullify window opens.",
            s3: "You answer with Nullify: the daub is cancelled, their line stays open, and 25 is marked on your board.",
            when: "Save it for a rival's game-winning skill. It also marks 25 for you, so it is never wasted.",
          },
        },
      },
      backToMarket: "Back to marketplace",
      storyTitle: "Story",
      howToTitle: "How to use",
      strengthsTitle: "Strengths",
      counterTitle: "Counterplay",
      modesNote:
        "Skills work in Standard rooms, and in VS Bot and Quick Match with Skills On. Casual is always skill-free. Until you play a card, its number is yours: rivals can't call it. Nullify's number stays open.",
      notFoundTitle: "No such page in the codex",
      notFoundBody: "This skill id isn't in the catalog (yet). New drops get their page the moment they're registered.",
      fallback: {
        story: "A new page of the codex is still being written. This skill's story arrives with its drop.",
        howTo: [
          "Add it to your loadout before a match with skills on.",
          "Play it on your turn and follow its prompt.",
          "Watch the Nullify window if one opens.",
        ],
        strengths: [
          "Every skill in the codex bends one rule of the hall.",
          "Limited charges make timing the real skill.",
          "Owning it is permanent - using it well is the game.",
        ],
        counter: "Check the match log - every skill teaches its own counterplay.",
      },
      /**
       * These entries are keyed by effectType, but some lore hardcodes facts
       * about one CURRENT listing - e.g. Nullify's "Only ten copies exist"
       * and the "(1 charge)" step texts - while supply and charges are set
       * per skillId. Re-audit this copy if a skill is re-listed or a second
       * sale of the same effectType drops with different numbers.
       */
      entries: {
        WILD_DAUB: {
          story:
            "Every caller in the hall obeys the draw - except a dauber carrying this. The Wild Daub is the oldest trick in TheBingoFi: a thumb pressed onto a cell no number ever named. For years the referees argued; the codex finally allowed it - one press per match, for anyone bold enough to carry it.",
          howTo: [
            "Add Wild Daub to your loadout before a match with skills on (2 skill slots, 1 charge).",
            "On your turn, play the card: the number on it (7) is marked on your board.",
            "Survive the Nullify window: any opponent holding Nullify may cancel the daub (your charge stays spent either way).",
            "No call needed, and the mark counts toward lines just like a called one. Rivals still need 7 called.",
          ],
          strengths: [
            "Plan your draft around 7 and it closes a line on demand.",
            "Ignores the call history completely: 7 is yours whenever you want it.",
            "Its mere presence makes opponents hoard Nullify and warp their loadouts.",
          ],
          counter: "Nullify cancels it. Time it for when every opposing Nullify charge is already spent.",
        },
        DOUBLE_CALL: {
          story:
            "Tempo is the hall's hidden currency, and the Double Call spends it all at once: two numbers named in a single breath. The crowd loves the sound. Opponents dread the silence just before it.",
          howTo: [
            "Add Double Call to your loadout before a match with skills on (1 charge).",
            "Play it on your turn: the number on it (22) is called.",
            "If no one Nullifies it, 22 marks every board and it's still your turn.",
            "Then make your normal call - two numbers in one turn.",
          ],
          strengths: [
            "Doubles your tempo for a turn - two steps toward your lines at once.",
            "Calls 22 without spending your call on it.",
            "Turns a losing race into a photo finish.",
          ],
          counter:
            "Nullify cancels it - and 22 marks your opponents' boards too, so play it when it helps you more than them.",
        },
        GHOST_CALL: {
          story:
            "Some numbers are whispered, not called. A Ghost Call slips past every other board in the room - only yours hears it. The caller's lips move, the hall stays silent, and one mark appears where no one else can follow.",
          howTo: [
            "Add Ghost Call to your loadout before a match with skills on (1 charge).",
            "Play it on your turn: the number on it (13) is yours.",
            "If no one Nullifies it, 13 marks ONLY your own board.",
            "13 is locked after that - nobody can call it, so rivals never get it.",
          ],
          strengths: [
            "Pure selfish value: you advance, opponents gain nothing.",
            "Denies 13 to the whole room for the rest of the match.",
            "You still make your normal call the same turn.",
          ],
          counter: "Nullify cancels it, and then 13 stays available for anyone to call normally.",
        },
        CELL_SWAP: {
          story:
            "The draft locks your board - unless you kept the architect's pencil. Cell Swap redraws fate mid-match: two of your cells trade places, and a dead corner becomes a live line. It happens too fast for anyone to object. Literally: no skill in the codex can interrupt it.",
          howTo: [
            "Add Cell Swap to your loadout before a match with skills on (1 charge).",
            "Play it on your turn and tap any cell on your own board: the number on the card (12) moves there.",
            "The two numbers trade places instantly - there is no Nullify window; it cannot be cancelled.",
            "Called marks follow the numbers: once 12 is called, it stays marked in its new cell. A Wild Daub or Nullify mark stays on its cell.",
          ],
          strengths: [
            "The only active skill Nullify cannot touch - it always resolves.",
            "Moves 12 into the line where it works hardest.",
            "Can complete a line - and win - the instant it resolves.",
          ],
          counter: "None. The codex lists its counter as '-'. The only defense is winning first.",
        },
        NULLIFY: {
          story:
            "The loudest play in the hall is a quiet no. Nullify is carried, not cast - a counter held in reserve that erases an opponent's masterpiece the moment it is declared. Only ten copies exist. Most players will never hold one.",
          howTo: [
            "Add Nullify to your loadout before a match with skills on (1 charge).",
            "You never play it on your own turn - it waits.",
            "When an opponent uses Wild Daub, Double Call, or Ghost Call, a window opens for you.",
            "Cancel to spend your charge and erase their skill (their charge stays spent too) - the number on your card (25) is marked on your board. Or pass and keep yours.",
          ],
          strengths: [
            "Hard-counters three of the four active skills.",
            "Every Nullify also marks 25 for you.",
            "Trades one-for-one, but always on your terms and your timing.",
          ],
          counter:
            "Cell Swap resolves too fast for it, and a spent Nullify protects no one - spend it on the play that matters.",
        },
      },
    } as CodexDictionary,
  },
  clubhouse: {
    /** PageHeader micro-label: the context above the title (components/shell/PageHeader.tsx). */
    headerLabel: "Community",
    title: "Clubhouse",
    report: "Report",
    reported: "Reported",
    mute: "Mute",
    mutedNote: { one: "You muted {count} player.", other: "You muted {count} players." },
    unmuteAll: "Unmute all",
    quickPhrases: {
      gg: "GG!",
      niceBoard: "Nice board!",
      rematch: "Rematch anyone?",
      bingo: "BINGO! 🎉",
    },
    clubs: {
      tab: "Club",
      battleTitle: "Club Battle - this week",
      battleHint:
        "Each club scores its top 10 members' BINGO wins against players or Bot Lv5+. Forfeits and repeat games against the same opponent the same day don't count. Resets every Monday (UTC).",
      empty: "No clubs yet. Found the first one!",
      createTitle: "Found a club",
      createHint: "Up to 30 players. Win together toward a weekly goal and climb the Club Battle.",
      nameLabel: "Club name",
      tagLabel: "Tag",
      create: "Found club",
      needName: "Pick a nickname first - it shows on the club roster.",
      join: "Join",
      view: "View",
      back: "All clubs",
      members: "{count}/30 members",
      rankLine: { one: "#{rank} this week · {count} win", other: "#{rank} this week · {count} wins" },
      goalTitle: "Weekly goal",
      goalLine: "{progress} / {target} wins",
      goalDone: "Goal reached!",
      roster: "Members",
      winsCount: { one: "{count} win", other: "{count} wins" },
      owner: "Owner",
      you: "You",
      clubFeed: "Club activity",
      leave: "Leave club",
      confirmLeave: "Tap again to leave",
    },
    feed: {
      tabActivity: "Activity",
      tabPosts: "Posts",
      emptyTitle: "No activity yet",
      emptyBody:
        "Wins against players or Bot Lv5+ (one per player every 10 minutes), Daily scores, weekly and season quests, every fifth level and Daily streak milestones show up here. Go make some news!",
      loadMore: "Load more",
      // The pill live cards wait behind, so none slides in under a stamp about to be tapped.
      newCards: { one: "{count} new card", other: "{count} new cards" },
      wonVsBot: "{name} beat Bot Lv{level} in {calls} calls",
      wonVs: "{name} won against {opponents} in {calls} calls",
      daily: "{name} scored {score} on Daily #{number}",
      quest: "{name} completed {quests}",
      levelUp: "{name} reached Level {level}",
      streak: "{name} is on a {days}-day Daily streak",
      clubJoined: "{name} joined [{tag}] {club}",
      clubGoal: "{name} sealed [{tag}] {club}'s weekly goal of {target} wins",
      skillsTag: "Skills on",
      stamps: {
        bingo: "BINGO!",
        gg: "GG",
        fire: "On fire",
        clap: "Nice",
      },
    },
    subtitle: "Big wins and milestones in Activity, your Club and the weekly Club Battle, and a global chat in Posts.",
    nicknamePrompt: "Set a nickname first to start chatting in the Clubhouse",
    nicknameLabel: "Nickname",
    nicknameSave: "Save",
    composerPlaceholder: 'Chat, talk strategy or show off your board... e.g. "GG! Anyone up for a rematch?"',
    send: "Send",
    attachSkillLabel: "Attach a skill",
    attachSkillNone: "No skill",
    attachBoardLabel: "Attach board",
    attachBoardActive: "Board attached",
    removeAttachment: "Remove attachment",
    connectForSkills: "Connect a wallet to attach a skill you own to a message. Text chat still works without one.",
    noSkillsOwned: "You don't own any skill NFTs to attach yet. Buy some on the Marketplace, or just chat.",
    emptyFeedTitle: "The Clubhouse is quiet",
    emptyHistory: "No messages yet. Be the first to say hi!",
    viewInMarket: "view in Market",
    resultWon: "Won",
    resultLost: "Lost",
    resultCalls: { one: "{count} call", other: "{count} calls" },
    resultOpponentPrefix: "Opponent: ",
    boardAttachmentLabel: "Board",
    replyPlaceholder: "Write a reply...",
    replyAction: "Reply",
    replyNicknamePrompt: "Set a nickname above first to reply.",
    cancelReply: "Cancel",
    // Split around the reply count: prefix + count + suffix.
    viewMoreRepliesPrefix: "View ",
    viewMoreRepliesSuffix: " more replies",
    hideReplies: "Hide replies",
    timeJustNow: "Just now",
    timeMinuteSuffix: "m",
    timeHourSuffix: "h",
    timeYesterday: "yesterday",
    timeDaySuffix: "d",
  },
  /**
   * The OWN-account profile (app/profile/page.tsx) - "who am I on this
   * account": nickname, progress, quests, and the collection when a wallet
   * is linked. Distinct from `profile` below, which is the PUBLIC
   * /profile/<address> collection card anyone can open.
   *
   * Vocabulary is deliberately borrowed rather than retyped, so only what is
   * genuinely new to this surface lives here: the header label is
   * `shell.myProfile` (the menu item that leads here), the level line is
   * `shell.level`, the quests heading is `home.quests`, and the stat labels
   * and nudges are `home.seasonPoints` / `home.record` / `home.recordValue` /
   * `home.nicknameHint` / `home.skillsEmpty` / `home.linkWalletNudge` - so
   * the two identity surfaces name the same numbers the same way.
   */
  myProfile: {
    /** PageHeader title for a player who has not picked a nickname yet. */
    guestTitle: "Guest player",
    levelPlaque: "Level",
    xpLabel: "Experience",
    winRate: "Win rate",
    skillsTitle: "Skills",
    addSkill: "Add a skill",
    /** PageHeader supporting line. */
    subtitle: "Your account at a glance - progress, quests, and the skills you own.",
    walletTitle: "Wallet",
    /** The linked wallet's public, shareable collection page - /profile/<address>. An account id is private and never goes into a URL. */
    viewPublicProfile: "View public collection",
    shareNote: "Sharing happens on your public collection page - it shows your wallet address, never your account.",
    /** Shown in place of the collection while no wallet is linked; guest play needs none (CLAUDE.md). */
    walletGuestNote:
      "Guest play works fully without a wallet. Link one to own Skill NFTs and earn Bingo Points for the season ranking.",
  },
  tour: {
    next: "Next",
    back: "Back",
    skip: "Skip the tour",
    later: "Maybe later",
    start: "Start my first match",
    resume: "Continue the tour",
    replay: "Take the tour",
    progress: "{n} / {total}",
    needName: "First, type a nickname in the box above. It's the name other players see. Then we'll play!",
    steps: {
      welcome: {
        title: "Welcome to TheBingoFi!",
        body: "I'm your guide. In one minute I'll show you around, then we'll play your first match together.",
      },
      learnDemo: {
        title: "A match in 20 seconds",
        body: "Everyone arranges the numbers 1-25 on their own board, then players take turns calling one. A called number is marked on every board.",
      },
      learnLines: {
        title: "Make lines",
        body: "Five marks in a row, a column or a diagonal make a line. The first player to finish 5 lines wins - that's BINGO.",
      },
      learnSkills: {
        title: "Skills bend the rules",
        body: "Skill cards act on the number printed on them: mark it for free, call it for everyone and still make your own call, or keep it for yourself. Turn Skills On when you play.",
      },
      play: {
        title: "Pick how to play",
        body: "Quick Match finds real players, VS Bot is for practice from Lv1 to Lv10, and a private room is for playing with friends.",
      },
      ready: {
        title: "Ready for your first match?",
        body: "We'll play VS Bot Lv1 and I'll tell you what to tap at every step.",
      },
    },
  },
  coach: {
    gotIt: "Got it",
    skip: "Skip the tips",
    tips: {
      draft: {
        title: "This is your board",
        body: "Tap two cells to swap their numbers, or press Shuffle. You call numbers yourself later, so keeping your favourite numbers in the same line helps.",
      },
      lock: {
        title: "Lock it in",
        body: "Happy with your board? Tap Lock Board and the match starts.",
      },
      firstCall: {
        title: "Your turn!",
        body: "Tap any number on your board to call it. It gets marked on every board - the bot's too.",
      },
      botTurn: {
        title: "The bot's turn",
        body: "Now the bot calls a number. Watch it light up on your board as well.",
      },
      strategy: {
        title: "Call with a plan",
        body: "Pick numbers that finish YOUR lines. Each line you complete lights a letter of B-I-N-G-O above the board.",
      },
      line: {
        title: "Your first line!",
        body: "That's one letter of BINGO. Four more lines and you win.",
      },
      won: {
        title: "BINGO! You won!",
        body: "You've got it. Next, try Quick Match against real players, or turn Skills On for a twist.",
      },
      lost: {
        title: "So close!",
        body: "The bot got there first this time. Every match teaches you something - try again, or face real players in Quick Match.",
      },
    },
  },
  profile: {
    heading: "Skill Collection",
    // A wallet the server has no player for (GET /profile/:address NOT_FOUND); its on-chain collection still shows.
    notPlayed: "No player found for this wallet: it hasn't played TheBingoFi yet.",
    totalItemsLabel: "Total items",
    loading: "Loading collection...",
    error: "Failed to load collection",
    empty: "No skill NFTs yet",
    copyLink: "Copy Link",
    linkCopied: "Link copied",
    shareX: "Share on X",
    shareTelegram: "Share on Telegram",
    shareText: "Check out my TheBingoFi skill collection",
    statLevel: "Level",
    statWins: "Wins",
    statWinRate: "Win rate",
    statPoints: "Season BP",
    statStreak: "Daily streak",
    /** Quest-reward cosmetics by id (QuestReward.cosmeticId); an id not listed reads as cosmeticFallback. */
    cosmetics: {
      badge_bot_lv10_slayer: "Bot Lv10 Slayer",
      frame_weekly_champion: "Weekly Champion",
    } as Record<string, string>,
    cosmeticFallback: "Quest reward",
    cosmeticsLabel: "Badges",
  },
  /** The app's 404 (app/not-found.tsx); its link home reuses `common.back`. */
  notFound: {
    title: "Page not found",
    body: "This page doesn't exist, or it has moved.",
  },
  /**
   * One player-facing sentence per `ErrorCode` on the wire (see
   * @thebingofi/protocol's errors.ts). The server's `error` field stays an
   * English developer diagnostic and is NEVER shown as-is when a `code` is
   * present - i18n/errors.ts's `errorMessage` looks the code up here first.
   *
   * Keys must stay exactly the ErrorCode union: errors.test.ts iterates
   * ALL_ERROR_CODES against both dictionaries, so a new code is a failing
   * test until it is spelled out in en AND ko.
   *
   * INVALID_PAYLOAD and INTERNAL are deliberately identical and vague: both
   * mean "a bug or something unexpected", and neither has anything useful
   * (or safe) to tell a player.
   */
  errors: {
    // -- engine ----------------------------------------------------------
    INVALID_BOARD: "That board isn't valid - it needs 25 different numbers from 1 to 25.",
    INVALID_PLAYER_COUNT: "A match needs between 2 and 5 players.",
    UNKNOWN_PLAYER: "We couldn't find you in this match. Try joining the room again.",
    NOT_YOUR_TURN: "It's not your turn yet.",
    INVALID_NUMBER: "Numbers must be between 1 and 25.",
    NUMBER_ALREADY_CALLED: "That number has already been called.",
    NUMBER_RESERVED: "That number is on an opponent's skill card. Only they can use it.",
    MATCH_FINISHED: "This match is already over.",
    MATCH_NOT_STARTED: "This match hasn't started yet.",
    SKILL_PENDING: "Wait for the skill in progress to resolve first.",
    SKILL_NOT_AVAILABLE: "That skill isn't in your loadout, or it's out of charges.",
    SKILL_INVALID_TARGET: "That card has no effect right now: its number is already marked or called.",
    NOT_AWAITING_RESPONSE: "There's no skill waiting for your answer.",
    INTERNAL: "Something went wrong - please try again.",
    // -- room lifecycle ---------------------------------------------------
    ROOM_NOT_FOUND: "No room found with that code.",
    ROOM_FULL: "That room is already full.",
    ROOM_ALREADY_STARTED: "That match has already started.",
    ROOM_MODE_UNAVAILABLE: "That game mode isn't available right now.",
    NOT_IN_ROOM: "You're not in a room.",
    ALREADY_IN_ROOM: "You're still seated in another match.",
    NOT_HOST: "Only the host can do that.",
    NOT_ENOUGH_PLAYERS: "You need at least 2 players to start.",
    WRONG_PHASE: "You can't do that at this point in the match.",
    RESULT_PENDING: "The result is still being saved. Try again in a moment.",
    SEAT_MOVED: "Your seat was opened in another tab or device.",
    // -- payload / form validation ----------------------------------------
    INVALID_NICKNAME:
      "Pick a nickname of 1-24 visible characters, with no blocked words and not posing as the game, its staff or a bot.",
    INVALID_ROOM_CODE: "That room code doesn't look right.",
    INVALID_BOT_LEVEL: "Pick a bot difficulty from 1 to 10.",
    INVALID_PAYLOAD: "Something went wrong - please try again.",
    // -- http auth ---------------------------------------------------------
    UNAUTHORIZED: "We couldn't confirm your session. Reload the page and try again.",
    FORBIDDEN: "You don't have permission to do that.",
    BANNED: "This account has been suspended.",
    NOT_FOUND: "That couldn't be found.",
    CREDIT_CLOSED: "Credit isn't available yet.",
    DAILY_GUEST_LIMIT:
      "Today's Daily plays for new accounts on this network are used up. Keep playing matches to become a regular player, or come back tomorrow.",
    // -- wallet link -------------------------------------------------------
    WALLET_NOT_LINKED: "Link your wallet first.",
    WALLET_NONCE_MISSING: "No signing request is open. Start the wallet link again.",
    WALLET_NONCE_EXPIRED: "That signing request expired. Try linking your wallet again.",
    WALLET_SIGNATURE_INVALID: "That signature doesn't match your wallet address.",
    WALLET_ALREADY_LINKED: "That wallet is already linked to another account.",
    ACCOUNT_ALREADY_LINKED: "This account is already linked to a different wallet.",
    // -- wallet login (sessions) --------------------------------------------
    WALLET_NO_ACCOUNT: "No account is linked to this wallet yet.",
    WALLET_LOGIN_IN_ROOM: "Leave the room before signing in with a wallet.",
    SIGNED_IN_ELSEWHERE: "Your account signed in on another device, so this one was signed out.",
    // -- loadout ------------------------------------------------------------
    LOADOUT_INVALID: "That loadout isn't valid for this wallet.",
    LOADOUT_NOT_OWNED: "You don't own one of those skills.",
    // -- clubhouse chat (née plaza) --------------------------------------------
    RATE_LIMITED: "You're sending messages too fast - wait a moment.",
    MESSAGE_EMPTY: "Write something first.",
    MESSAGE_TOO_LONG: "That message is too long.",
    INVALID_ATTACHMENT: "That attachment isn't valid.",
    REPLY_TARGET_NOT_FOUND: "The message you're replying to is gone.",
    PLAY_FIRST: "Finish one match first. Then you can post and stamp in the Clubhouse and found or join a club.",
    CLUB_NAME_TAKEN: "That club name is already taken.",
    CLUB_TAG_TAKEN: "That club tag is already taken.",
    CLUB_FULL: "That club is full (30 members).",
    ALREADY_IN_CLUB: "You're already in a club. Leave it first.",
    NOT_IN_CLUB: "You're not in a club.",
    INVALID_CLUB_NAME:
      "Club names are 3-24 letters, digits, spaces, _ or -, with no blocked words and not posing as the game or its staff. Tags are 2-4 Latin letters (A-Z) or digits.",
    REPLY_DEPTH_EXCEEDED: "You can't reply to a reply.",
    REPLY_TARGET_TOO_OLD: "That post is too old to reply to.",
    // -- infrastructure --------------------------------------------------------
    CHAIN_UNAVAILABLE: "On-chain data is unavailable right now. Please try again shortly.",
    ORIGIN_NOT_ALLOWED: "This site isn't allowed to connect to the game server.",
    // -- test-ETH faucet -------------------------------------------------------
    FAUCET_UNAVAILABLE: "The faucet can't send right now. Try again later or use the GIWA faucet.",
    FAUCET_NOT_READY: "You can't claim test ETH yet.",
  },
} as const;
