import { brandVocabulary } from "@thebingofi/i18n";

import type { LandingDictionary } from "./index.ts";

/**
 * Korean marketing copy - the launch-market language (GIWA is Dunamu/Upbit's
 * L2). Same house style as the game app's dictionary, so a visitor moving from
 * the site into the app reads one voice:
 * - Product nouns stay Latin: TheBingoFi, GIWA, BINGO / B-I-N-G-O, the
 *   five skill names, OP Stack, ERC-1155. They are printed that way on the
 *   NFTs, in the on-chain catalog, and in GIWA's own docs.
 * - Established Korean gaming loanwords elsewhere: 데일리 챌린지, 퀘스트,
 *   마켓플레이스, 로드아웃, 랭킹, 클럽하우스, 매치, 드래프트, 빙고 포인트.
 * - Polite formal register (-습니다 / -하세요) for sentences; concise noun
 *   phrases for nav items, labels, and buttons, the way Korean games write them.
 * - Glossary: 드래프트(draft) / 콜(call, the noun/loanword — "숫자를 부르다" is
 *   the plain verb phrase for the action and is fine in prose) / 마킹(mark) /
 *   라인(line) / 보드(board) / 로드아웃(loadout) / 차지(charge) / 차례(turn) /
 *   상대(opponent) / 지갑(wallet) / 소유권(ownership) / 스킬 NFT(Skill NFT).
 * - Counters attach directly to the numeral (라인 5개, 2~5명, 1회, 1초), and a
 *   numeric range uses the Korean tilde, not an en-dash.
 */
export const ko: LandingDictionary = {
  meta: {
    title: "TheBingoFi — 전략 멀티플레이어 빙고",
    description:
      "보드를 직접 드래프트하고 차례대로 숫자를 부르는, 사행성 없는 무료 플레이 빙고입니다. 웹2 게임플레이, 그리고 GIWA 기반 스킬 NFT의 웹3 소유권.",
    ogAlt: "TheBingoFi — GIWA의 전략 빙고",
  },
  nav: {
    howToPlay: "게임 방법",
    modes: "게임 모드",
    skills: "스킬",
    social: "커뮤니티",
    onchain: "온체인",
    primaryLabel: "주 메뉴",
    languageNames: { en: "English", ko: "한국어" },
  },
  bar: {
    brand: "THEBINGOFI",
    season: "SEASON 01",
    year: "MMXXVI",
    line1: "무료 플레이",
    line2: "베팅 없음",
    launch: brandVocabulary.ko.launchApp,
    menuOpen: "메뉴 열기",
    menuClose: "메뉴 닫기",
  },
  menu: {
    networkLabel: "네트워크",
    networkValue: "GIWA Sepolia · chain 91342",
    playLabel: "플레이",
    playValue: "app.thebingofi.xyz",
    copyright: "© THEBINGOFI MMXXVI",
    followLabel: "팔로우",
    followX: "X에서 TheBingoFi 보기",
  },
  hero: {
    headline: "THEBINGOFI",
    caption: ["전략의 정수:", "보드를 드래프트하고, 숫자를 부르고,", "라인을 가져가세요."],
  },
  beats: {
    origin: {
      label: "시작",
      body: "TheBingoFi는 하나의 질문에서 시작했습니다. 빙고가 실력의 게임이라면 어떨까? 2~5명이 각자 5×5 보드를 드래프트하고, 차례대로 숫자를 부르며, 라인 5개를 향해 달립니다. 주사위도, 하우스도, 탓할 운도 없습니다.",
    },
    premise: {
      label: "전제",
      body: "베팅할 것이 없는 무료 플레이 게임입니다. 모든 매치는 게임 서버에서 진행되고, 체인에는 여러분이 소유한 것만 기록됩니다. 보상은 XP, 빙고 포인트, 코스메틱이며 돈은 결코 아닙니다.",
    },
    skills: {
      aside:
        "스타터 스킬 5종(Wild Daub, Double Call, Ghost Call, Cell Swap, Nullify)은 GIWA에서 소유하고, 게임 서버에서 처리되며, 매치 중에는 온체인에서 실행되지 않습니다.",
      label: "진행",
      body: "의도를 담아 드래프트하세요. 타이밍을 재서 숫자를 부르세요. 판이 뒤집히는 순간에 차지 2회를 쓰거나, 상대가 스킬을 꺼내는 순간을 위해 Nullify를 아껴 두세요.",
    },
    find: ["당신의", "모드를", "찾으세요"],
  },
  howToPlay: {
    title: "게임 규칙",
    subtitle:
      "세 단계, 하나의 보드, 운에 맡기지 않습니다. 모든 숫자는 플레이어가 직접 부르기 때문에 매 콜이 곧 전략입니다.",
    factLabel: "방당 플레이어 수",
    steps: [
      {
        title: "보드 드래프트하기",
        body: "1부터 25까지의 숫자를 5×5 보드에 직접 배치합니다. 내 배치는 상대에게 보이지 않습니다.",
      },
      {
        title: "차례대로 숫자 부르기",
        body: "플레이어가 차례대로 숫자를 하나씩 부릅니다. 부른 숫자는 모든 보드에 마킹됩니다.",
      },
      {
        title: "먼저 라인 5개 완성하기",
        body: "가로, 세로, 대각선 — 라인을 하나 완성할 때마다 B‑I‑N‑G‑O 글자가 하나씩 켜집니다. 다섯 글자를 모두 켜면 매치 승리입니다.",
      },
    ],
  },
  modes: {
    title: "플레이 방식 4가지",
    subtitle: "게스트로 바로 시작하세요. 플레이하는 데 지갑은 필요 없습니다.",
    playCta: "지금 플레이",
  },
  skills: {
    title: "스킬 NFT",
    subtitle:
      "매치 도중에 꺼내 쓰는 액티브 카드입니다. 온체인에서 소유하고 스탠다드 방, VS 봇, 퀵 매치에서 사용하세요.",
    counterLabel: "대응",
    chargeNote: "매치당 차지 1회",
    loadoutNote:
      "로드아웃에는 스킬을 최대 2개까지 넣을 수 있습니다. 모든 효과는 게임 서버에서 처리되며, 매치 중에 온체인에서 실행되는 것은 없습니다.",
  },
  social: {
    title: "매일 플레이하세요",
    subtitle: "데일리 퍼즐, 퀘스트, 공개 클럽하우스가 매치와 매치 사이를 이어 줍니다.",
    tiles: {
      daily: {
        title: "데일리 챌린지",
        body: "하루에 하나, 전 세계가 똑같이 푸는 시드 기반 퍼즐입니다. 빠르게 풀고, 그리드를 공유하고, 데일리 랭킹을 끌어올리세요.",
      },
      quests: { title: "퀘스트", body: "XP와 빙고 포인트를 주는 일일·주간 목표입니다." },
      plaza: {
        title: "클럽하우스",
        body: "큰 승리마다 올라오는 활동 카드, 주간 목표와 클럽 배틀이 있는 클럽, 그리고 글로벌 채팅이 있습니다.",
      },
      market: {
        title: "마켓플레이스",
        body: "스킬 NFT의 1차 판매입니다. 동적 가격과 5% 크리에이터 로열티가 적용되며, 스킨은 나중에 추가됩니다.",
      },
      profiles: { title: "공개 프로필", body: "모든 지갑에는 컬렉션을 보여 주는 공유 가능한 프로필이 있습니다." },
    },
    openInApp: "앱에서 열기",
  },
  onchain: {
    title: "웹2 게임플레이, 웹3 소유권",
    body: "매치는 전부 게임 서버에서 진행됩니다. 가스도, 지갑 팝업도, 블록을 기다리는 시간도 없습니다. 체인에는 소유한 것만 기록됩니다. 모든 스킬(그리고 나중에는 스킨)을 담는 ERC-1155 컬렉션 하나, 각 아이템을 설명하는 레지스트리, 그리고 구매 시점에 민팅하는 마켓플레이스입니다.",
    facts: {
      networkLabel: "네트워크",
      networkValue: "GIWA Sepolia (OP Stack L2)",
      chainIdLabel: "체인 ID",
      blockTimeLabel: "블록 타임",
      blockTimeValue: "1초",
    },
    contractsTitle: "배포된 컨트랙트",
    contractName: "컨트랙트",
    contractAddress: "주소",
    viewOnExplorer: "익스플로러에서 보기",
    previous: "이전 컨트랙트",
    next: "다음 컨트랙트",
    roles: {
      SkillRegistry: "스킬 카탈로그",
      SkillFactory: "새 스킬 등록",
      SkillCollection: "ERC-1155 소유권",
      Marketplace: "1차 판매 · 로열티 5%",
    },
    mainnetNote: "GIWA 메인넷은 아직 열리지 않았습니다. 모든 기능은 GIWA Sepolia 테스트넷에서 동작합니다.",
  },
  closing: {
    statement: {
      lead: "저희는 운을 팔지 않습니다.",
      middle: "실력으로 넘어설 가치가 있는 보드를—",
      close: "콜 하나하나로 쌓아 올립니다.",
    },
    subtext:
      "모든 매치는 드래프트로 시작해 기록으로 끝납니다. 판돈도, 상금도, 지급도 없습니다. 오직 실력이 라인으로 옮겨질 뿐입니다. 온체인에서 소유한 것은 여러분의 것이고, 매치에서 얻는 것은 XP와 빙고 포인트, 코스메틱입니다.",
    network: "GIWA Sepolia · chain 91342",
    cta: "앱 실행하기",
    copyright: "© THEBINGOFI MMXXVI",
  },
  footer: {
    whitepaper: "백서",
    explorer: "블록 익스플로러",
    disclaimer:
      "TheBingoFi는 무료 플레이 게임입니다. 베팅도, 상금 지급도 없습니다. 보상은 XP, 빙고 포인트, 코스메틱뿐입니다.",
  },
};

/**
 * Paths whose Korean value is deliberately identical to the English one, so
 * the leftover guard in dictionary.test.ts does not read them as untranslated.
 * Keep this list minimal and exact - a stale entry fails its own test.
 */
export const KO_INTENTIONALLY_LATIN: readonly string[] = [
  // The language switcher names each language in that language, in both locales.
  "nav.languageNames.en",
  "nav.languageNames.ko",
  // The wordmark, set in Latin capitals in every locale - in the bar, and as
  // the giant `<h1>` the hero is built around.
  "bar.brand",
  "hero.headline",
  // A season number and a Roman numeral year: the bar's editorial furniture,
  // printed the same way on both pages.
  "bar.season",
  "bar.year",
  // Chain name + chain id, and the app's own hostname - identifiers, not prose.
  "menu.networkValue",
  "menu.playValue",
  // A symbol, the Latin wordmark, and a Roman numeral.
  "menu.copyright",
  // Network name + OP Stack are Latin product nouns (GIWA's own docs print them this way).
  "onchain.facts.networkValue",
  // Chain name + chain id again, in the closing's footer row.
  "closing.network",
  // A symbol, the Latin wordmark, and a Roman numeral.
  "closing.copyright",
];
