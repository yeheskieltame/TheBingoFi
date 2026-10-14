import type { Metadata } from "next";
import { Suspense } from "react";

import DailyView from "@/components/daily/DailyView";
import { challengeQuery, parseChallenge } from "@/lib/dailyChallenge";

interface DailyPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Server shell for /daily: a "beat my Daily" link (lib/dailyChallenge.ts)
 * gets its own title and preview image, so the link unfurls as a challenge
 * in X/Telegram; a plain (or forged) link unfurls as the generic Daily card.
 * Metadata renders without the viewer's locale, so it is English, like
 * /profile's.
 */
export async function generateMetadata({ searchParams }: DailyPageProps): Promise<Metadata> {
  const params = await searchParams;
  const challenge = parseChallenge({ get: (name) => (typeof params[name] === "string" ? params[name] : null) });
  const title = challenge
    ? `${challenge.nickname} got BINGO in ${challenge.calls} calls on Daily #${challenge.number}. Can you beat it?`
    : "Daily Challenge · TheBingoFi";
  const description = challenge
    ? "Same numbers for everyone today. Arrange your board and beat their score on TheBingoFi."
    : "Same numbers for everyone today. Arrange your board and reach BINGO in the fewest calls.";
  const image = challenge ? `/og/daily?${challengeQuery(challenge)}` : "/og/daily";
  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default function DailyPage() {
  // DailyView reads the challenge from useSearchParams, which needs a Suspense boundary.
  return (
    <Suspense>
      <DailyView />
    </Suspense>
  );
}
