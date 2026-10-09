import { FaPaw } from "react-icons/fa";

export interface GoldCoinProps {
  /** Diameter class, e.g. "size-5". */
  readonly className?: string;
  /** Float and spin (globals.css `.coin-float`); off for coins that sit inline next to a number. */
  readonly floating?: boolean;
  /** Per-coin rhythm so a cluster never moves in lockstep. */
  readonly delay?: number;
  readonly duration?: number;
}

/** Dumb: the lobby's gold paw coin - Bingo Points' icon and the hero's floating loot. Decorative. */
export default function GoldCoin({ className = "size-5", floating = false, delay = 0, duration = 3.6 }: GoldCoinProps) {
  const coin = (
    <span aria-hidden className={`gold-coin grid shrink-0 place-items-center rounded-full ${className}`}>
      <FaPaw className="size-[48%] text-[#9a5a08] drop-shadow-[0_1px_0_rgb(255_240_190/0.7)]" />
    </span>
  );
  if (!floating) return coin;
  return (
    <span
      aria-hidden
      className="coin-float inline-block [perspective:400px]"
      style={
        {
          "--float-delay": `${delay}s`,
          "--float-duration": `${duration}s`,
          "--spin-duration": `${duration * 1.4}s`,
        } as React.CSSProperties
      }
    >
      {coin}
    </span>
  );
}
