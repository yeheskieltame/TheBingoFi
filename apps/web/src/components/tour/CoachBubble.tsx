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
        el.scrollIntoView({ block: "center", behavior: "smooth" });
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

  // Below the target when it fits, else above, else the bottom edge; no target = bottom centre.
  let placement: React.CSSProperties | undefined;
  if (box && typeof window !== "undefined") {
    const below = box.top + box.height + PAD + GAP;
    const above = box.top - PAD - GAP - bubbleHeight;
    // A target taller than the room left: sit at the bottom edge rather than over its top.
    const top =
      below + bubbleHeight + EDGE <= window.innerHeight
        ? below
        : above >= EDGE
          ? above
          : window.innerHeight - EDGE - bubbleHeight;
    const width = Math.min(352, window.innerWidth - EDGE * 2);
    const centre = box.left + box.width / 2;
    const left = Math.min(Math.max(EDGE, centre - width / 2), window.innerWidth - EDGE - width);
    placement = { top, left, width };
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]">
      {box ? (
        <div
          aria-hidden
          className="coach-ring absolute rounded-2xl ring-2 ring-gold-bright transition-all duration-300"
          style={{
            top: box.top - PAD,
            left: box.left - PAD,
            width: box.width + PAD * 2,
            height: box.height + PAD * 2,
            // The pulse animates box-shadow, so the dim rides along as a second shadow.
            ...(dim ? ({ "--coach-dim": "0 0 0 9999px rgb(4 6 14 / 0.62)" } as React.CSSProperties) : {}),
          }}
        />
      ) : (
        dim && <div aria-hidden className="absolute inset-0 bg-[rgb(4_6_14/0.62)]" />
      )}

      <div
        ref={bubbleRef}
        role="dialog"
        aria-label={title}
        style={placement}
        className={`rise-in pointer-events-auto absolute flex gap-3 rounded-3xl border border-gold/40 bg-hall-deep/95 p-4 shadow-2xl shadow-black/60 backdrop-blur-md ${
          placement ? "" : "inset-x-4 bottom-24 mx-auto max-w-[22rem] lg:bottom-8"
        }`}
      >
        <Image
          src="/images/mascot.webp"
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
