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
 *   마켓플레이스, 로드아웃, 랭킹, 플라자, 매치, 드래프트.
 * - Polite formal register (-습니다 / -하세요) for sentences; concise noun
 *   phrases for nav items, labels, and buttons, the way Korean games write them.
 * - Glossary: 드래프트(draft) / 숫자 부르기(call) / 마킹(mark) / 라인(line) /
 *   보드(board) / 로드아웃(loadout) / 차지(charge) / 차례(turn) / 상대(opponent) /
 *   지갑(wallet) / 소유권(ownership) / 스킬 NFT(Skill NFT).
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
    whitepaper: "백서",
    primaryLabel: "주 메뉴",
    languageLabel: "언어",
    languageNames: { en: "English", ko: "한국어" },
    skipToContent: "본문으로 건너뛰기",
  },
  hero: {
    eyebrow: "무료 플레이 · 사행성 없음 · GIWA L2",
    headline: "보드를 드래프트하고, 숫자를 부르고, BINGO를 차지하세요.",
    subheadline:
      "운이 아니라 전략으로 이기는 턴제 빙고입니다. 5×5 보드를 직접 짜고, 상대보다 앞서 숫자를 불러 가장 먼저 라인 5개를 완성하세요.",
    ctaPrimary: brandVocabulary.ko.launchApp,
    ctaSecondary: "백서 읽기",
    facts: {
      players: "한 방에 2~5명",
      skills: "스킬 NFT 5개",
      zeroTx: "플레이 중 트랜잭션 0건",
      chain: "GIWA Sepolia에서 운영 중",
    },
  },
  stage: {
    eyebrowScroll: "스크롤해서 한 차례씩 플레이하세요",
    tickerIdle: "첫 숫자를 기다리는 중",
    tickerCall: "{n}번째 콜 · 숫자 {value}",
    boardLabel: "데모 빙고 보드",
    status: "라인 {lines}/5 · 부른 숫자 {called}/25",
    bingo: "BINGO — 라인 5개 완성. 이제 여러분 차례입니다.",
    replay: "다시 보기",
    sideWords: ["드래프트", "콜", "마킹", "라인", "스킬", "차지", "Nullify", "승리"],
    reducedMotionNote: "애니메이션이 꺼져 있습니다 — 라인 5개를 완성하고 B‑I‑N‑G‑O가 모두 켜진 최종 보드입니다.",
  },
  marquee: {
    words: [
      "내 보드 드래프트하기",
      "차례대로 숫자 부르기",
      "모든 보드에 마킹",
      "라인 5개면 승리",
      "로드아웃당 스킬 2개",
      "매치당 차지 1회",
      "Nullify 대응 시간 15초",
      "무료 플레이",
      "웹3 소유권",
    ],
  },
  howToPlay: {
    title: "게임 방법",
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
    subtitle: "매치 도중에 꺼내 쓰는 액티브 카드입니다. 온체인에서 소유하고 스탠다드 방에서 사용하세요.",
    counterLabel: "대응",
    chargeNote: "매치당 차지 1회",
    carousel: { label: "스킬 덱", prev: "이전 스킬", next: "다음 스킬", cardOf: "스킬 {i}/{n}" },
    loadoutNote:
      "로드아웃에는 스킬을 최대 2개까지 넣을 수 있습니다. 모든 효과는 게임 서버에서 처리되며, 매치 중에 온체인에서 실행되는 것은 없습니다.",
  },
  social: {
    title: "매일 플레이하세요",
    subtitle: "데일리 퍼즐, 퀘스트, 공개 플라자가 매치와 매치 사이를 이어 줍니다.",
    tiles: {
      daily: {
        title: "데일리 챌린지",
        body: "하루에 하나, 전 세계가 똑같이 푸는 시드 기반 퍼즐입니다. 빠르게 풀고, 그리드를 공유하고, 일일 랭킹을 끌어올리세요.",
      },
      quests: { title: "퀘스트", body: "XP와 시즌 포인트를 주는 일일·주간 목표입니다." },
      plaza: { title: "플라자", body: "스킬 카드와 매치 결과를 자랑할 수 있는 글로벌 채팅입니다." },
      market: {
        title: "마켓플레이스",
        body: "스킬·스킨 NFT의 1차 판매입니다. 동적 가격과 5% 크리에이터 로열티가 적용됩니다.",
      },
      profiles: { title: "공개 프로필", body: "모든 지갑에는 컬렉션을 보여 주는 공유 가능한 프로필이 있습니다." },
    },
    openInApp: "앱에서 열기",
  },
  onchain: {
    title: "웹2 게임플레이, 웹3 소유권",
    body: "매치는 전부 게임 서버에서 진행됩니다. 가스도, 지갑 팝업도, 블록을 기다리는 시간도 없습니다. 체인에는 소유한 것만 기록됩니다. 모든 스킬과 스킨을 담는 ERC-1155 컬렉션 하나, 각 아이템을 설명하는 레지스트리, 그리고 구매 시점에 민팅하는 마켓플레이스입니다.",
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
    mainnetNote: "GIWA 메인넷은 아직 열리지 않았습니다. 모든 기능은 GIWA Sepolia 테스트넷에서 동작합니다.",
  },
  footer: {
    whitepaper: "백서",
    github: "GitHub",
    explorer: "블록 익스플로러",
    copyright: "© {year} TheBingoFi",
    disclaimer:
      "TheBingoFi는 무료 플레이 게임입니다. 베팅도, 상금 지급도 없습니다. 보상은 XP, 시즌 포인트, 코스메틱뿐입니다.",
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
  // Network name + OP Stack are Latin product nouns (GIWA's own docs print them this way).
  "onchain.facts.networkValue",
  // A symbol, a placeholder, and the Latin wordmark - nothing to translate.
  "footer.copyright",
  // GitHub is the platform's brand name, written in Latin in Korean too.
  "footer.github",
];
