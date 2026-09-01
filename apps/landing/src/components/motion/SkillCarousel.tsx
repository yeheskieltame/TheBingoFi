"use client";

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { TiltCard } from "@/components/motion/TiltCard";
import { cardCounter, cardPose, circularOffset, stepBy } from "@/lib/carousel";

/** How far a pointer has to travel across the stage before it counts as a swipe. */
const SWIPE_THRESHOLD = 40;

export interface SkillCarouselCard {
  readonly key: string;
  readonly name: string;
  readonly effect: string;
  readonly counterLabel: string;
  readonly counter: string;
  readonly chargeNote: string;
  /** `<SkillArt/>`, rendered by the server and passed through as a node. */
  readonly art: ReactNode;
}

export interface SkillCarouselLabels {
  /** The deck's accessible name - `aria-roledescription` needs one. */
  readonly label: string;
  readonly prev: string;
  readonly next: string;
  /** "Skill {i} of {n}". */
  readonly cardOf: string;
}

export interface SkillCarouselProps {
  readonly cards: readonly SkillCarouselCard[];
  readonly labels: SkillCarouselLabels;
}

/**
 * The five Skill NFTs as a deck on a perspective stage: the active card stands
 * upright in the middle, its neighbours recede and turn to face it. Poses come
 * from `src/lib/carousel.ts`; this file only wires them to state and to the
 * controls.
 *
 * There is no autoplay and no flip (plan, Amendments). A card that moves on
 * its own steals attention from the hero, which is the page's one loud thing,
 * and would need a pause control to satisfy WCAG 2.2.2; a card that turns
 * hides half its own copy. So every word of every card is on its front face,
 * in the DOM, at all times, and the only card that moves by itself is the one
 * in front leaning towards the pointer (`TiltCard`).
 *
 * Accessibility: the deck is a labelled `role="group"`, the active card is
 * `aria-current`, and NOTHING is `aria-hidden` - a screen reader reads all five
 * cards in order regardless of where the deck happens to be turned. There is
 * deliberately no live region: the hero owns the page's only one, and the
 * position counter below the deck says the same thing in plain text. The
 * receded cards keep their opacity at or above 0.85, where `text-ice` still
 * clears 6:1 on the night background.
 */
export function SkillCarousel({ cards, labels }: SkillCarouselProps) {
  // The server renders card 0 in the centre with all five present, so the deck
  // is complete before hydration and nothing jumps when it arrives.
  const [active, setActive] = useState(0);
  const swipeFrom = useRef<number | null>(null);

  const go = useCallback(
    (delta: number) => setActive((current) => stepBy(current, delta, cards.length)),
    [cards.length],
  );

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Fires while either control has focus, which is the deck's only tab stop:
    // the stage itself is not focusable, so there is no unlabelled tab stop.
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      go(1);
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    swipeFrom.current = event.clientX;
    // Capture, so a drag released outside the stage still finishes here rather
    // than leaving `swipeFrom` set until the next press.
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from === null) return;
    const travelled = event.clientX - from;
    // Never preventDefault: a vertical drag has to keep scrolling the page.
    if (Math.abs(travelled) >= SWIPE_THRESHOLD) go(travelled < 0 ? 1 : -1);
  }

  return (
    <div onKeyDown={handleKeyDown}>
      {/* The soft edge, and the clip that keeps the fan from widening the
          page. Both sit OUTSIDE `.card-stage`: a mask and an `overflow` are
          grouping properties, and either one on the element that carries
          `perspective` flattens the scene. `overflow-x-clip` rather than
          `overflow-hidden` so the cards' floor shadow still bleeds
          vertically - and rather than nothing at all, because the mask hides
          the overflowing cards without removing them from layout overflow,
          which on a phone is 140 px of sideways scroll. `touch-pan-y` tells
          the browser this element only claims vertical panning, so a
          horizontal touch drag stays a pointer gesture and reaches
          `handlePointerUp` instead of being cancelled as a page scroll
          (`pointercancel`), while a vertical touch still scrolls the page. */}
      <div
        className="deck-fade touch-pan-y overflow-x-clip"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => (swipeFrom.current = null)}
      >
        <div role="group" aria-roledescription="carousel" aria-label={labels.label} className="card-stage relative">
          {/* A real list inside the group, so the roledescription does not cost
              a screen reader the "5 items" announcement. */}
          <ul className="card-deck relative">
            {cards.map((card, index) => {
              const offset = circularOffset(index, active, cards.length);
              const pose = cardPose(offset);
              return (
                <li
                  key={card.key}
                  aria-current={offset === 0 ? "true" : undefined}
                  style={{
                    // `--deck-spread` narrows the whole fan on a phone; the
                    // pose table stays one set of numbers for every width.
                    transform: `translate3d(calc(${pose.x}% * var(--deck-spread)), 0, ${pose.z}px) rotateY(${pose.rotateY}deg)`,
                    opacity: pose.opacity,
                    zIndex: pose.zIndex,
                  }}
                  className="deck-card"
                >
                  {/* Only the card in front leans towards the pointer. The
                      tilt sits INSIDE the pose so the two transforms compose
                      instead of fighting, and the face carries the surface so
                      the card's own edge shadow tilts with it. */}
                  <TiltCard className="size-full" disabled={offset !== 0}>
                    {/* The face is FULLY opaque, not `/95`. The cards overlap on
                        screen by ~120 px at 1440 and by more once `--deck-spread`
                        narrows the fan, so a face that passes even 5 % of what is
                        behind it prints the receded card's sentences across the
                        front card's own - two sets of body copy on one surface,
                        which reads as a rendering fault rather than as depth.
                        The 3D sort order is correct; only the alpha was wrong.
                        `.glass`'s ring and inset highlight still carry the
                        surface, so the card looks the same otherwise. */}
                    <div className="deck-face glass flex size-full flex-col items-center justify-center gap-2 overflow-hidden bg-night-soft p-5 text-center">
                      <span className="drop-shadow-[0_10px_24px_rgba(7,12,20,0.8)]">{card.art}</span>
                      <h3 className="font-display text-base font-bold text-frost">{card.name}</h3>
                      <p className="text-sm leading-relaxed text-ice">{card.effect}</p>
                      <span aria-hidden className="h-px w-8 bg-white/15" />
                      <p className="text-xs leading-snug text-ice">
                        <span className="font-display font-bold text-frost">{card.counterLabel}:</span> {card.counter}
                      </p>
                      <p className="rounded-full bg-white/8 px-2.5 py-1 text-xs leading-none text-ice ring-1 ring-inset ring-white/10">
                        {card.chargeNote}
                      </p>
                    </div>
                  </TiltCard>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-center gap-5">
        <DeckButton label={labels.prev} onClick={() => go(-1)} direction="prev" />
        <p className="min-w-28 text-center font-mono text-xs tabular-nums text-ice">
          {cardCounter(labels.cardOf, active, cards.length)}
        </p>
        <DeckButton label={labels.next} onClick={() => go(1)} direction="next" />
      </div>
    </div>
  );
}

interface DeckButtonProps {
  readonly label: string;
  readonly onClick: () => void;
  readonly direction: "prev" | "next";
}

/** A 44px round control - the arrow is decorative, the label is the name. */
function DeckButton({ label, onClick, direction }: DeckButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex size-11 items-center justify-center rounded-full border border-white/15 text-ice transition-colors hover:border-white/35 hover:text-frost focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost focus-visible:ring-offset-2 focus-visible:ring-offset-night"
    >
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-5">
        <path
          d={direction === "prev" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
