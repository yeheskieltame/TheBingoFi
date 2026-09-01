/** How many copies of the phrase the track holds; `marquee-scroll` moves it
 *  by -50 %, i.e. exactly two copies, so the loop is seamless. */
const COPIES = 4;

export interface MarqueeProps {
  /** The glossary, in reading order - joined into one scrolling phrase. */
  readonly words: readonly string[];
}

/**
 * The glossary strip under the hero: the whole game in nine fragments, on a
 * loop. Pure CSS (`.marquee-track`), so this stays a Server Component and the
 * band costs no client JavaScript; the reduced-motion block in globals.css
 * parks it.
 *
 * The visible track is `aria-hidden` because it repeats itself four times; the
 * `sr-only` sentence above it gives a screen reader the same words once.
 */
export function Marquee({ words }: MarqueeProps) {
  const phrase = words.join(" · ");

  return (
    <div className="border-y border-white/10 bg-glacier-deep/40 py-4 backdrop-blur">
      <p className="sr-only">{phrase}</p>
      <div
        aria-hidden
        className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]"
      >
        <div className="marquee-track">
          {Array.from({ length: COPIES }, (_, copy) => (
            <span
              key={copy}
              className="shrink-0 whitespace-nowrap px-4 font-display text-[clamp(1.25rem,3vw,2.25rem)] font-bold uppercase leading-none tracking-tight text-frost/90"
            >
              {phrase}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
