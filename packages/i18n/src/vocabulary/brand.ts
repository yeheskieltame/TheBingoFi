/**
 * Product-level copy. The name is a Latin proper noun in every locale (the
 * wordmark is drawn that way); everything around it is translated.
 */

import type { Locale } from "../locale.ts";

export interface BrandCopy {
  /** Latin in every locale - it is the wordmark. */
  readonly productName: string;
  readonly tagline: string;
  readonly launchApp: string;
}

export const brandVocabulary: Readonly<Record<Locale, BrandCopy>> = {
  en: {
    productName: "TheBingoFi",
    tagline: "Strategic bingo. Web2 gameplay, web3 ownership",
    launchApp: "Launch App",
  },
  ko: {
    productName: "TheBingoFi",
    tagline: "전략 빙고. 웹2 게임플레이, 웹3 소유권",
    launchApp: "앱 실행하기",
  },
};
