import { brandVocabulary } from "@thebingofi/i18n";

/**
 * English marketing copy - the base dictionary. Its shape (via `typeof en` in
 * ./index.ts) is the contract every other locale must satisfy, so a key added
 * here is a compile error in ko.ts until it is translated.
 *
 * Copy shared with the game app - here, the Launch App button - is composed
 * from @thebingofi/i18n's vocabulary rather than retyped, so the two surfaces
 * cannot drift. Anything landing-specific lives here.
 */

const brand = brandVocabulary.en;

export const en = {
  meta: {
    title: "TheBingoFi — Strategic multiplayer bingo",
    description:
      "Free-to-play, non-gambling bingo where you draft your own board and call numbers in turns. Web2 gameplay, web3 ownership of Skill NFTs on GIWA.",
    ogAlt: "TheBingoFi — strategic bingo on GIWA",
  },
  nav: {
    howToPlay: "How to play",
    modes: "Modes",
    skills: "Skills",
    social: "Community",
    onchain: "On-chain",
    primaryLabel: "Primary",
    // Each language names itself, so both locales print the same pair.
    languageNames: { en: "English", ko: "한국어" },
  },
  /**
   * The fixed top bar. Every string is set in 10px tracked capitals, so these
   * are written the way they are printed - two-word blocks, no sentences. The
   * Launch App label comes from the shared vocabulary rather than being
   * retyped in capitals here: CSS does the shouting.
   */
  bar: {
    brand: "THEBINGOFI",
    season: "SEASON 01",
    year: "MMXXVI",
    line1: "FREE TO PLAY",
    line2: "NOTHING TO WAGER",
    launch: brand.launchApp,
    menuOpen: "Open menu",
    menuClose: "Close menu",
  },
  /**
   * The curtain menu's bottom row. Its five links reuse `nav.*`, so only the
   * two label/value pairs and the copyright live here.
   */
  menu: {
    networkLabel: "Network",
    networkValue: "GIWA Sepolia · chain 91342",
    playLabel: "Play",
    playValue: "app.thebingofi.xyz",
    copyright: "© THEBINGOFI MMXXVI",
    followLabel: "Follow",
    followX: "TheBingoFi on X",
  },
  hero: {
    /** The wordmark IS the page's one `<h1>` - the e2e suite asserts on it. */
    headline: "THEBINGOFI",
    /** The bottom-left caption, one array entry per printed line. */
    caption: ["STRATEGY REFINED:", "DRAFT THE BOARD, CALL THE NUMBER,", "TAKE THE LINE."],
  },
  /**
   * The four editorial beats that travel through the pinned hero, one per
   * fifth of its scroll. Beat 4 carries two blocks (an aside at the top right
   * and a dark card at the bottom left); beat 5 is a display headline, one
   * array entry per line.
   */
  beats: {
    origin: {
      label: "ORIGIN",
      body: "TheBingoFi began as a question: what if bingo were a game of skill? Two to five players draft their own 5×5 boards, call the numbers in turns, and race to five lines — no dice, no house, no luck to blame.",
    },
    premise: {
      label: "Premise",
      body: "A free-to-play game with nothing to wager. Every match runs on our servers; the chain only records what you own. Rewards are XP, Bingo Points, and cosmetics — never money.",
    },
    skills: {
      /*
       * The five are characterised, not named: the Skills section below is the
       * catalogue and prints every name in full, and the Playwright contract
       * suite pins "Wild Daub" to exactly one element on the page.
       */
      aside:
        "Five starter skills — a free mark, a double call, a hidden call, a swap, a counter — owned on GIWA, resolved on the game server, never on-chain mid-match.",
      label: "Process",
      body: "Draft with intent. Call with timing. Spend your two charges when the board turns — or hold Nullify for the moment your opponent plays theirs.",
    },
    find: ["FIND", "YOUR", "MODE"],
  },
  howToPlay: {
    title: "The rules",
    subtitle:
      "Three steps, one board, no luck of the draw. Every number is called by a player, so every call is a decision.",
    factLabel: "Players per room",
    steps: [
      {
        title: "Draft your board",
        body: "Arrange the numbers 1–25 on your 5×5 board. Your layout stays hidden from opponents.",
      },
      {
        title: "Call numbers in turns",
        body: "Players take turns calling a number. Every call marks that number on every board.",
      },
      {
        title: "First to five lines wins",
        body: "Rows, columns, or diagonals — each completed line lights a B‑I‑N‑G‑O letter. Five letters and the match is yours.",
      },
    ],
  },
  modes: {
    title: "Four ways to play",
    subtitle: "Jump in as a guest — no wallet needed to play.",
    playCta: "Play now",
  },
  skills: {
    title: "Skill NFTs",
    subtitle: "Active cards you play mid-match. Own them on-chain, use them in Standard rooms, VS Bot and Quick Match.",
    counterLabel: "Counter",
    chargeNote: "1 charge per match",
    loadoutNote:
      "Up to 2 skills per loadout. Every effect resolves on the game server — nothing is executed on-chain during a match.",
  },
  social: {
    title: "Play every day",
    subtitle: "Daily puzzles, quests, and a public clubhouse keep the game moving between matches.",
    tiles: {
      daily: {
        title: "Daily Challenge",
        body: "One seeded puzzle a day, the same for everyone. Beat it fast, share your grid, climb the daily leaderboard.",
      },
      quests: { title: "Quests", body: "Daily and weekly goals that pay out XP and Bingo Points." },
      plaza: {
        title: "Clubhouse",
        body: "Activity cards for every big win, clubs with a weekly goal and the Club Battle, and a global chat.",
      },
      market: {
        title: "Marketplace",
        body: "Primary sales of Skill NFTs with dynamic pricing and a 5% creator royalty. Skins come later.",
      },
      profiles: {
        title: "Public profiles",
        body: "Every wallet has a shareable profile that showcases its collection.",
      },
    },
    openInApp: "Open in app",
  },
  onchain: {
    title: "Web2 gameplay, web3 ownership",
    body: "Matches run entirely on the game server — no gas, no wallet pop-ups, no waiting for blocks. The chain records only what you own: one ERC-1155 collection for every skill (and, later, skins), a registry that describes them, and a marketplace that mints on purchase.",
    facts: {
      networkLabel: "Network",
      networkValue: "GIWA Sepolia (OP Stack L2)",
      chainIdLabel: "Chain ID",
      blockTimeLabel: "Block time",
      blockTimeValue: "1 second",
    },
    contractsTitle: "Deployed contracts",
    contractName: "Contract",
    contractAddress: "Address",
    viewOnExplorer: "View on explorer",
    previous: "Previous contract",
    next: "Next contract",
    roles: {
      SkillRegistry: "The skill catalogue",
      SkillFactory: "Adds new skills",
      SkillCollection: "ERC-1155 ownership",
      Marketplace: "Primary sales · 5% royalty",
    },
    mainnetNote: "GIWA mainnet is not live yet — everything runs on the GIWA Sepolia testnet.",
  },
  /**
   * The closing that ends the page, over the snowy-night scene: the project's
   * thesis in one centred column, the way in, and the site's footer row. The
   * statement is three parts because the lead is set large and the other two a
   * tone quieter underneath; they read as one sentence.
   */
  closing: {
    statement: {
      lead: "We don't sell luck.",
      middle: "We build a board worth outplaying.",
      close: "One call at a time.",
    },
    subtext:
      "Every match begins as a draft and ends as a record. No stakes, no pot, no payouts — only skill translated into lines. What you own on-chain is yours; what you win in a match is XP, Bingo Points, and cosmetics.",
    network: "GIWA Sepolia · chain 91342",
    cta: "Launch the app",
    copyright: "© THEBINGOFI MMXXVI",
  },
  footer: {
    whitepaper: "Whitepaper",
    explorer: "Block explorer",
    disclaimer:
      "TheBingoFi is a free-to-play game. No wagering, no payouts — rewards are XP, Bingo Points, and cosmetics.",
  },
} as const;
