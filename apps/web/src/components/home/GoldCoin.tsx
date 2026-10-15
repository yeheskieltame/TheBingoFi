import Image from "next/image";

export interface GoldCoinProps {
  /** Diameter class, e.g. "size-5". */
  readonly className?: string;
  /** Float and spin (globals.css `.coin-float`); off for coins that sit inline next to a number. */
  readonly floating?: boolean;
  /** Per-coin rhythm so a cluster never moves in lockstep. */
  readonly delay?: number;
  readonly duration?: number;
}

/** Dumb: the Bingo Coin (the BingoFi grid logo struck in gold) - Bingo Points' icon and the hero's floating loot. Decorative. */
export default function GoldCoin({ className = "size-5", floating = false, delay = 0, duration = 3.6 }: GoldCoinProps) {
  const coin = (
    <Image
      src="/images/bingo-coin.webp"
      alt=""
      aria-hidden
      width={64}
      height={64}
      className={`gold-coin inline-block shrink-0 ${className}`}
    />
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
