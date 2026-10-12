import type { IconType } from "react-icons";
import { LuCheck, LuGamepad2, LuGrid3X3, LuShare2, LuStar, LuSwords, LuUsers, LuZap } from "react-icons/lu";

/** An icon per engine event type, in the lobby's blue (play) and violet (social). */
const BADGES: Record<string, { readonly icon: IconType; readonly tone: string }> = {
  match_played: { icon: LuGamepad2, tone: "from-[#4f8dff] to-[#1d3f9e]" },
  match_won: { icon: LuSwords, tone: "from-[#4f8dff] to-[#1d3f9e]" },
  line_completed: { icon: LuGrid3X3, tone: "from-[#38c4ff] to-[#1a5f9e]" },
  skill_used: { icon: LuZap, tone: "from-[#38c4ff] to-[#1a5f9e]" },
  friend_invited: { icon: LuUsers, tone: "from-[#c084fc] to-[#6b21a8]" },
  result_shared: { icon: LuShare2, tone: "from-[#c084fc] to-[#6b21a8]" },
};
const FALLBACK = { icon: LuStar, tone: "from-[#ffd66b] to-[#a8620c]" };

/** Dumb: a quest's square badge (Home's quest peek and /quests); a completed quest wears a gold check. Decorative. */
export default function QuestBadge({
  eventType,
  done = false,
}: {
  readonly eventType: string;
  readonly done?: boolean;
}) {
  const badge = BADGES[eventType] ?? FALLBACK;
  const Icon = badge.icon;
  return (
    <span
      aria-hidden
      className={`relative grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-b ${badge.tone} shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_4px_10px_-3px_rgb(0_0_0/0.6)] ring-1 ring-white/15`}
    >
      <Icon className="size-5 text-white drop-shadow" />
      {done && (
        <span className="gold-coin absolute -bottom-1.5 -right-1.5 grid size-5 place-items-center rounded-full">
          <LuCheck className="size-3 text-[#5a3409]" strokeWidth={3.5} />
        </span>
      )}
    </span>
  );
}
