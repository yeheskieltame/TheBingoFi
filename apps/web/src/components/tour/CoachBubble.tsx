"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { LuX } from "react-icons/lu";

import { visibleTarget } from "@/lib/tour";

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

const GAP = 14;
const EDGE = 16;
const PAD = 8;
const TALL = 0.7;

function sameBox(a: Box | null, b: Box | null): boolean {
  return a?.top === b?.top && a?.left === b?.left && a?.width === b?.width && a?.height === b?.height;
}

export interface CoachBubbleProps {
  /** `data-tour` value to point at; none = the guide talks from the bottom of the screen. */
  readonly target?: string;
  readonly title: string;
  readonly body: string;
  /** "3 / 11" style progress, if any. */
  readonly progress?: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
  /** Dim everything but the target (the page tour); off for the in-match coach, which must not hide the board. */
  readonly dim?: boolean;
  /**
   * Sit beside the target when the screen has room (the in-match coach): below
   * the board are its own controls - Shuffle, Lock Board, the skill hand.
   */
  readonly preferSide?: boolean;
  /** Where a bubble with no target sits; "top" keeps a result screen's buttons free. */
  readonly edge?: "top" | "bottom";
  readonly children?: React.ReactNode;
}

/**
 * The mascot's speech bubble, plus a gold ring around whatever it is talking
 * about. Purely an overlay: the ring never takes clicks, so the player can
 * tap the very thing it points at. The target is re-measured every frame,
 * because pages load and scroll under it.
 */
export default function CoachBubble({
  target,
  title,
  body,
  progress,
  closeLabel,
  onClose,
  dim = false,
  preferSide = false,
  edge = "bottom",
  children,
}: CoachBubbleProps) {
  const [box, setBox] = useState<Box | null>(null);
  const [bubbleHeight, setBubbleHeight] = useState(0);
  const bubbleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!target) return;
    let frame = 0;
    let scrolled = false;
    let last: Box | null = null;
    const tick = () => {
      const el = visibleTarget(target);
      if (el && !scrolled) {
        const tall = el.getBoundingClientRect().height > window.innerHeight * TALL;
        el.scrollIntoView({ block: tall ? "start" : "center", behavior: "smooth" });
        scrolled = true;
      }
      const r = el?.getBoundingClientRect();
      const next = r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null;
      if (!sameBox(last, next)) {
        last = next;
        setBox(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      setBox(null);
    };
  }, [target]);

  useEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBubbleHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Beside the target if asked and there is room; else below it when it fits, else above, else
  // the bottom edge. No target = the bottom (or top) centre.
  let placement: React.CSSProperties | undefined;
  const tall = box !== null && typeof window !== "undefined" && box.height > window.innerHeight * TALL;
  const ring = tall ? null : box;
  const width = typeof window !== "undefined" ? Math.min(352, window.innerWidth - EDGE * 2) : 0;
  const rightOf = ring ? ring.left + ring.width + PAD + GAP : 0;
  const leftOf = ring ? ring.left - PAD - GAP - width : 0;
  const side =
    ring && preferSide && typeof window !== "undefined"
      ? rightOf + width + EDGE <= window.innerWidth
        ? rightOf
        : leftOf >= EDGE
          ? leftOf
          : null
      : null;
  if (ring && side !== null) {
    const centred = ring.top + ring.height / 2 - bubbleHeight / 2;
    placement = { top: Math.min(Math.max(EDGE, centred), window.innerHeight - EDGE - bubbleHeight), left: side, width };
  } else if (ring && preferSide && typeof window !== "undefined") {
    placement = { top: EDGE, left: (window.innerWidth - width) / 2, width };
  } else if (ring && typeof window !== "undefined") {
    const box = ring;
    const below = box.top + box.height + PAD + GAP;
    const above = box.top - PAD - GAP - bubbleHeight;
    // A target taller than the room left: sit at the bottom edge rather than over its top.
    const top =
      below + bubbleHeight + EDGE <= window.innerHeight
        ? below
        : above >= EDGE
          ? above
          : window.innerHeight - EDGE - bubbleHeight;
    const centre = box.left + box.width / 2;
    const left = Math.min(Math.max(EDGE, centre - width / 2), window.innerWidth - EDGE - width);
    placement = { top, left, width };
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]">
      {ring ? (
        <div
          aria-hidden
          className="coach-ring absolute rounded-2xl ring-2 ring-gold-bright transition-all duration-300"
          style={{
            top: ring.top - PAD,
            left: ring.left - PAD,
            width: ring.width + PAD * 2,
            height: ring.height + PAD * 2,
            // The pulse animates box-shadow, so the dim rides along as a second shadow.
            ...(dim ? ({ "--coach-dim": "0 0 0 9999px rgb(4 6 14 / 0.62)" } as React.CSSProperties) : {}),
          }}
        />
      ) : (
        dim && !tall && <div aria-hidden className="absolute inset-0 bg-[rgb(4_6_14/0.62)]" />
      )}

      <div
        ref={bubbleRef}
        role="dialog"
        aria-label={title}
        style={placement}
        // Opaque: the gold title has to read over lit BINGO letters too.
        className={`rise-in pointer-events-auto absolute flex gap-3 rounded-3xl border border-gold/40 bg-hall-deep p-4 shadow-2xl shadow-black/60 ${
          placement ? "" : `inset-x-4 mx-auto max-w-[22rem] ${edge === "top" ? "top-4" : "bottom-24 lg:bottom-8"}`
        }`}
      >
        <Image
          src="/images/angel.webp"
          alt=""
          width={56}
          height={56}
          className="coach-mascot size-14 shrink-0 self-start object-contain drop-shadow-[0_6px_10px_rgb(0_0_0/0.5)]"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-display text-base font-bold leading-tight text-gold-bright">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              title={closeLabel}
              className="-mr-1 -mt-1 rounded-full p-1 text-cream-muted transition-colors hover:bg-white/10 hover:text-cream"
            >
              <LuX aria-hidden className="size-4" />
            </button>
          </div>
          <p className="text-sm leading-relaxed text-cream/90">{body}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {progress && (
              <span className="font-display text-xs font-bold text-cream-muted tabular-nums">{progress}</span>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
