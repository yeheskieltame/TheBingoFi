import GiltFrame from "@/components/ornament/GiltFrame";
import type { DailyLeaderboardEntry } from "@/lib/api";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import PlayerLink from "@/components/PlayerLink";

export interface DailyLeaderboardProps {
  readonly entries: readonly DailyLeaderboardEntry[];
  /** The viewer's nickname: their row gets a "You" tag. */
  readonly you?: string;
}

/** Medals for the top 3; the rest use plain rank numbers. */
const MEDALS = ["🥇", "🥈", "🥉"] as const;

/**
 * Dumb: GET /daily/leaderboard results, best score per nickname, already
 * sorted by the server. The top three are made to stand out (podium) since
 * that's what brings people back every day; the rest is a dense list.
 */
export default function DailyLeaderboard({ entries, you }: DailyLeaderboardProps) {
  const locale = useLocale();
  const t = strings[locale].daily.leaderboard;
  const podium = entries.slice(0, 3);
  const rest = entries.slice(3);

  return (
    <section className="space-y-4">
      {entries.length === 0 ? (
        <p className="text-center text-xs text-cream-muted">{t.empty}</p>
      ) : (
        <>
          <ol className="space-y-2">
            {podium.map((entry, index) => (
              <li
                key={entry.nickname}
                // The podium is ranked by VALUE, not by rings (spec
                // 2026-09-04 §1): the leader sits one surface step up on
                // `bg-card-raised` with a gold score, the other two on the
                // hall-deep well underneath it.
                className={`relative flex items-center gap-3 rounded-2xl px-3 py-2.5 ${
                  index === 0 ? "bg-card-raised" : "bg-hall-deep"
                }`}
              >
                {/* GILT (spec 2026-09-04 §4): the dialog's leaderboard gets the
                    hairline only, and only on the LEADER's row - the one place
                    on this list where gold means glory. Filigree corners on a
                    table row would cage it. */}
                {index === 0 && <GiltFrame corners={false} className="rounded-2xl" />}
                <span aria-hidden className={index === 0 ? "text-2xl" : "text-xl"}>
                  {MEDALS[index]}
                </span>
                <span className="min-w-0 flex-1 truncate font-display font-bold text-cream">
                  <PlayerLink nickname={entry.nickname} wallet={entry.wallet} />
                  {entry.nickname === you && <YouTag label={t.you} />}
                </span>
                <span className="text-right">
                  <span
                    className={`block text-lg font-bold leading-none ${index === 0 ? "font-regal text-gilt" : "font-display text-cream"}`}
                  >
                    {entry.score}
                  </span>
                  <span className="text-[0.65rem] uppercase tracking-wide text-cream-muted">
                    {entry.callsToBingo} {t.callsToBingo}
                  </span>
                </span>
              </li>
            ))}
          </ol>

          {rest.length > 0 && (
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="text-[0.65rem] uppercase tracking-wide text-cream-muted">
                  <th scope="col" className="pb-1.5 pr-2 font-medium">
                    {t.rank}
                  </th>
                  <th scope="col" className="pb-1.5 pr-2 font-medium">
                    {t.nickname}
                  </th>
                  <th scope="col" className="pb-1.5 pr-2 text-right font-medium">
                    {t.score}
                  </th>
                  <th scope="col" className="pb-1.5 text-right font-medium">
                    {t.callsToBingo}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rest.map((entry, index) => (
                  <tr key={entry.nickname} className="border-t border-cream/10">
                    <td className="py-1.5 pr-2 font-display font-bold text-cream-muted">{index + 4}</td>
                    <td className="py-1.5 pr-2 font-medium text-cream">
                      <PlayerLink nickname={entry.nickname} wallet={entry.wallet} />
                      {entry.nickname === you && <YouTag label={t.you} />}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-display font-bold text-cream">{entry.score}</td>
                    <td className="py-1.5 text-right text-cream-muted">{entry.callsToBingo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}

function YouTag({ label }: { readonly label: string }) {
  return (
    <span className="ml-2 rounded-full bg-gold/20 px-2 py-0.5 align-middle font-game text-[10px] uppercase tracking-wider text-gold-bright">
      {label}
    </span>
  );
}
