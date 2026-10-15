import Image from "next/image";
import { LuSparkle } from "react-icons/lu";

import GoldCoin from "@/components/home/GoldCoin";

/** Loot orbiting the cub: position in its box, size, and rhythm - staggered so nothing moves in lockstep. */
const COINS = [
  { left: "-6%", top: "16%", size: "size-9 sm:size-11", delay: 0, duration: 3.4 },
  { left: "80%", top: "4%", size: "size-7 sm:size-9", delay: 0.9, duration: 3.9 },
  { left: "86%", top: "56%", size: "size-9 sm:size-12", delay: 1.7, duration: 3.6 },
  { left: "2%", top: "70%", size: "size-6 sm:size-8", delay: 2.3, duration: 4.2 },
] as const;

const SPARKS = [
  { left: "18%", top: "2%", delay: 0.4 },
  { left: "70%", top: "34%", delay: 1.4 },
  { left: "-10%", top: "48%", delay: 2.1 },
  { left: "96%", top: "28%", delay: 0.9 },
] as const;

/**
 * Dumb: the lobby's hero - the mascot out in the world beside the greeting,
 * bobbing (globals.css `.mascot-pop`), with gold paw coins spinning around it
 * and sparks twinkling. Decorative only.
 */
export default function HeroCub() {
  return (
    // `right-3` on a phone: the right-hand coin would otherwise poke past the screen edge into a sideways scroll.
    <div
      aria-hidden
      className="mascot-pop pointer-events-none absolute right-3 top-6 size-40 sm:right-0 sm:top-0 sm:size-56 lg:-top-6 lg:right-[2%] lg:size-64"
    >
      <span className="mascot-shadow absolute bottom-[3%] left-1/2 h-[7%] w-[40%] -translate-x-1/2 rounded-[50%] bg-black/60 blur-md" />
      <span className="mascot-body absolute inset-0">
        <Image
          src="/images/mascot.webp"
          alt=""
          fill
          priority
          sizes="256px"
          className="object-contain object-bottom drop-shadow-[0_18px_30px_rgb(0_0_0/0.6)]"
        />
      </span>
      {COINS.map((coin) => (
        <span key={`${coin.left}-${coin.top}`} className="absolute" style={{ left: coin.left, top: coin.top }}>
          <GoldCoin floating className={coin.size} delay={coin.delay} duration={coin.duration} />
        </span>
      ))}
      {SPARKS.map((spark) => (
        <LuSparkle
          key={`${spark.left}-${spark.top}`}
          className="twinkle absolute size-4 fill-[#fff1c4] text-[#fff1c4] drop-shadow-[0_0_6px_rgb(255_210_120/0.9)]"
          style={{ left: spark.left, top: spark.top, "--twinkle-delay": `${spark.delay}s` } as React.CSSProperties}
        />
      ))}
    </div>
  );
}
