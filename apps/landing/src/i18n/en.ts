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
    whitepaper: "Whitepaper",
    primaryLabel: "Primary",
    languageLabel: "Language",
    // Each language names itself, so both locales print the same pair.
    languageNames: { en: "English", ko: "한국어" },
    skipToContent: "Skip to content",
  },
  hero: {
    eyebrow: "Free-to-play · Non-gambling · GIWA L2",
    headline: "Draft your board. Call the numbers. Claim the BINGO.",
    subheadline:
      "Turn-based bingo where strategy beats luck. Build your own 5×5 board, out-call your opponents, and be the first to five lines.",
    ctaPrimary: brand.launchApp,
    ctaSecondary: "Read the whitepaper",
    facts: {
      players: "2–5 players per room",
      skills: "5 Skill NFTs",
      zeroTx: "Zero transactions while playing",
      chain: "Live on GIWA Sepolia",
    },
  },
  /**
   * The hero's playable board: the scroll-driven simulation's own labels. The
   * ticker and status strings are templates - {n}, {value}, {lines} and
   * {called} are filled in by the client island, which is why they are one
   * string here rather than concatenated fragments.
   */
  stage: {
    eyebrowScroll: "Scroll to play a turn",
    tickerIdle: "Waiting for the first call",
    tickerCall: "Call {n} · number {value}",
    boardLabel: "Demo bingo board",
    status: "{lines}/5 lines · {called} of 25 numbers called",
    bingo: "BINGO — five lines. Your turn now.",
    replay: "Replay",
    sideWords: ["draft", "call", "mark", "line", "skill", "charge", "nullify", "win"],
    reducedMotionNote: "Animation is off — this is the finished board: five lines, B‑I‑N‑G‑O lit.",
  },
  /** The glossary strip under the hero - the whole game in nine fragments. */
  marquee: {
    words: [
      "draft your board",
      "call in turns",
      "mark every board",
      "five lines win",
      "two skills per loadout",
      "one charge per match",
      "15-second nullify window",
      "free to play",
      "web3 ownership",
    ],
  },
  howToPlay: {
    title: "How to play",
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
    subtitle: "Active cards you play mid-match. Own them on-chain, use them in Standard rooms.",
    counterLabel: "Counter",
    chargeNote: "1 charge per match",
    /** The deck's name, its button names, and the position counter template. */
    carousel: { label: "Skill deck", prev: "Previous skill", next: "Next skill", cardOf: "Skill {i} of {n}" },
    loadoutNote:
      "Up to 2 skills per loadout. Every effect resolves on the game server — nothing is executed on-chain during a match.",
  },
  social: {
    title: "Play every day",
    subtitle: "Daily puzzles, quests, and a public plaza keep the game moving between matches.",
    tiles: {
      daily: {
        title: "Daily Challenge",
        body: "One seeded puzzle a day, the same for everyone. Beat it fast, share your grid, climb the daily leaderboard.",
      },
      quests: { title: "Quests", body: "Daily and weekly goals that pay out XP and season points." },
      plaza: { title: "Plaza", body: "A global chat where you can show off your skill cards and match results." },
      market: {
        title: "Marketplace",
        body: "Primary sales of Skill and Skin NFTs with dynamic pricing and a 5% creator royalty.",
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
    body: "Matches run entirely on the game server — no gas, no wallet pop-ups, no waiting for blocks. The chain records only what you own: one ERC-1155 collection for every skill and skin, a registry that describes them, and a marketplace that mints on purchase.",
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
    mainnetNote: "GIWA mainnet is not live yet — everything runs on the GIWA Sepolia testnet.",
  },
  footer: {
    whitepaper: "Whitepaper",
    github: "GitHub",
    explorer: "Block explorer",
    copyright: "© {year} TheBingoFi",
    disclaimer:
      "TheBingoFi is a free-to-play game. No wagering, no payouts — rewards are XP, season points, and cosmetics.",
  },
} as const;
