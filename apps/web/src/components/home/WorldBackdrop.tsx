import Image from "next/image";

/** Star specks over the sky: viewport position, size and rhythm (fixed, so server and client agree). */
const STARS = [
  [8, 6, 2, 0],
  [16, 22, 1.5, 1.2],
  [27, 9, 2.5, 2.1],
  [35, 30, 1.5, 0.6],
  [44, 4, 2, 1.8],
  [52, 18, 1.5, 2.6],
  [61, 8, 2.5, 0.3],
  [69, 26, 1.5, 1.5],
  [77, 12, 2, 2.4],
  [85, 4, 1.5, 0.9],
  [92, 20, 2.5, 1.9],
  [12, 40, 1.5, 2.8],
  [58, 38, 2, 1.1],
  [81, 36, 1.5, 0.4],
] as const;

/**
 * Dumb: the lobby's world - the fantasy kingdom fixed behind the whole page,
 * drifting very slowly, darkened toward the bottom (where the denser cards
 * sit) and the top-left (where the greeting sits), with stars twinkling in
 * its sky. It paints over the launcher's ember field on this page only.
 */
export default function WorldBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#0a0e2a]">
      <Image
        src="/images/world.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="world-drift object-cover object-[50%_40%]"
      />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(10_14_42/0.25)_0%,rgb(10_14_42/0.55)_45%,rgb(10_14_42/0.9)_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_18%_8%,rgb(10_14_42/0.6),transparent_70%)]" />
      {STARS.map(([left, top, size, delay]) => (
        <span
          key={`${left}-${top}`}
          className="twinkle absolute rounded-full bg-[#fff6d8] shadow-[0_0_8px_2px_rgb(255_230_170/0.7)]"
          style={
            {
              left: `${left}%`,
              top: `${top}%`,
              width: size,
              height: size,
              "--twinkle-delay": `${delay}s`,
              "--twinkle-duration": `${2.4 + (delay % 1.5)}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
