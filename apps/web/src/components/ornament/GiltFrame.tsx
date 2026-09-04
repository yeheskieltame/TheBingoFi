import { useId } from "react";

/**
 * GILT ornament kit (spec 2026-09-04 §2) - the ornate card treatment.
 *
 * THE RULE the whole kit obeys: gold is FRAME AND GLORY (outlines, filigree,
 * emblems, display titles), arctic is ACTION (fills, bars, links, live
 * states). Nothing here paints an interactive fill.
 *
 * `GiltFrame` renders as an ABSOLUTELY POSITIONED, pointer-transparent
 * OVERLAY, so it can be dropped inside any card that is already `relative`
 * without changing that card's layout, padding, or hit targets by a single
 * pixel. It never wraps content and never introduces a stacking/scroll
 * context of its own beyond the overlay itself.
 */

/** Positions and mirror transforms for the four corners, starting at top-left and going clockwise. */
const CORNER_PLACEMENT = [
  "left-0 top-0",
  "right-0 top-0 -scale-x-100",
  "right-0 bottom-0 -scale-100",
  "left-0 bottom-0 -scale-y-100",
] as const;

export interface GiltCornerProps {
  readonly className?: string;
  /**
   * Ids of the two gradients this corner paints with, so a frame can define
   * them ONCE for all four of its corners (see `GiltFrame`). Omit both and
   * the corner carries its own `<defs>` - handy for a one-off ornament, but
   * four times the markup inside a frame.
   */
  readonly metalId?: string;
  readonly armId?: string;
}

/**
 * One corner filigree, drawn by hand: an L-bracket whose arms dissolve into
 * the surface, a scroll volute springing from the elbow, and the volute's dot
 * terminal ("the eye").
 *
 * The volute is a logarithmic spiral (r = a·e^(bθ), ~0.99 of a turn, sampled
 * into seven cubics) rather than a stack of guessed arcs - that is what makes
 * it read as drawn ornament instead of clip-art, and what keeps it legible
 * when it renders at 16px. Stroke weights (1.55 arm / 1.3 volute / 0.98 eye
 * radius, in a 24-unit box) were picked by rendering candidates at 16/18/20/24
 * px against `card`: lighter arms turned the frame into a plain rounded
 * rectangle, heavier ones closed the volute's eye into a blob.
 *
 * The arms are painted with a FADING gradient - transparent at both tips,
 * lit at the elbow. A solid stroke made the four corners read as an
 * interrupted border; fading tips make them read as ornament sitting on the
 * card.
 */
export function GiltCorner({ className, metalId, armId }: GiltCornerProps) {
  const localId = useId();
  const ownDefs = metalId === undefined && armId === undefined;
  const metal = metalId ?? `${localId}-metal`;
  const arm = armId ?? `${localId}-arm`;

  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden focusable="false" className={className}>
      {ownDefs && (
        <defs>
          <GiltGradients metalId={metal} armId={arm} />
        </defs>
      )}
      {/* 1 - the bracket: two arms and a quarter-round elbow (r = 4.3). */}
      <path
        d="M23 1.9H6.2C3.83 1.9 1.9 3.83 1.9 6.2V23"
        stroke={`url(#${arm})`}
        strokeWidth="1.55"
        strokeLinecap="round"
      />
      {/* 2 - the volute: unwinds out of the elbow and curls inward. */}
      <path
        d="M9.28 9.22C9.35 9.07 9.5 8.93 9.73 8.88C9.96 8.83 10.27 8.87 10.54 9.08C10.81 9.3 11.04 9.68 11.05 10.19C11.07 10.69 10.84 11.31 10.28 11.79C9.72 12.27 8.81 12.59 7.75 12.4C6.68 12.21 5.47 11.47 4.71 10.09C3.94 8.71 3.65 6.66 4.51 4.51"
        stroke={`url(#${metal})`}
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      {/* 3 - the dot terminal at the heart of the curl. */}
      <circle cx="9.7" cy="9.6" r="0.98" fill={`url(#${metal})`} />
    </svg>
  );
}

/**
 * The two paint servers every ornament shares, emitted into a single `<defs>`.
 *
 * - `metal` is `--gradient-gilt` expressed as an SVG gradient (the CSS custom
 *   property cannot be used as an SVG paint server, so the stops are repeated
 *   here; keep the two in step).
 * - `arm` is the same metal with its ends faded out, for strokes that must
 *   dissolve rather than stop.
 */
export function GiltGradients({ metalId, armId }: { readonly metalId: string; readonly armId: string }) {
  return (
    <>
      <linearGradient id={metalId} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#7A5B28" />
        <stop offset="35%" stopColor="#C9A86A" />
        <stop offset="52%" stopColor="#F0E2C4" />
        <stop offset="70%" stopColor="#C9A86A" />
        <stop offset="100%" stopColor="#7A5B28" />
      </linearGradient>
      <linearGradient id={armId} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#C9A86A" stopOpacity="0" />
        <stop offset="22%" stopColor="#C9A86A" stopOpacity="0.85" />
        <stop offset="50%" stopColor="#F0E2C4" />
        <stop offset="78%" stopColor="#C9A86A" stopOpacity="0.85" />
        <stop offset="100%" stopColor="#C9A86A" stopOpacity="0" />
      </linearGradient>
    </>
  );
}

export interface GiltFrameProps {
  /** Extra ornament layered inside the frame (a ribbon, a crest). Rarely needed - the frame is decoration, not a wrapper. */
  readonly children?: React.ReactNode;
  /** Corner filigrees. `false` = the hairline + aura only, the pressure valve for list-dense cards (spec §2). */
  readonly corners?: boolean;
  /** Float the frame one step inside the card's edge instead of tracing it. */
  readonly inset?: boolean;
  /** Extra classes on the overlay - normally the `rounded-*` that must match the host card. */
  readonly className?: string;
}

export default function GiltFrame({ children, corners = true, inset = false, className }: GiltFrameProps) {
  const id = useId();
  const metalId = `${id}-metal`;
  const armId = `${id}-arm`;

  return (
    <span
      aria-hidden
      // `absolute` + `pointer-events-none`: the host card keeps its own
      // layout, padding and hit targets untouched. The caller supplies the
      // matching radius through `className` (the overlay cannot read it).
      className={`pointer-events-none absolute rounded-[inherit] ${inset ? "inset-1.5" : "inset-0"} ${className ?? ""}`}
    >
      {/* ONE <defs> per frame, shared by all four corners - and skipped
          entirely by the hairline-only variant, which paints in CSS. */}
      {corners && (
        <svg width="0" height="0" aria-hidden focusable="false" className="absolute">
          <defs>
            <GiltGradients metalId={metalId} armId={armId} />
          </defs>
        </svg>
      )}

      {/* The 1px gilt hairline + the soft gold aura. See globals.css for why
          the two boxes are mask layers rather than background layers. */}
      <span className="gilt-edge absolute inset-0 rounded-[inherit]" />
      <span className="absolute inset-0 rounded-[inherit] shadow-[var(--shadow-gilt)]" />

      {/*
       * LUMEN (spec 2026-09-04 §5) - the LIT INNER EDGE: a 1px warm line
       * sitting just INSIDE the gilt hairline, so a framed box reads as a
       * bevel catching the canvas's gold light rather than as an outline
       * drawn on a flat panel.
       *
       * `inset-px` (not `inset-0`) is the whole point: the hairline above
       * already owns the outermost pixel row, and a highlight painted at
       * inset-0 would land underneath it and never be seen. One pixel in, the
       * two read as a single lit edge - metal, then the light on it.
       *
       * This is the frame's own light and lands on EVERY framed box,
       * including the ones that are not cards (the active rail pill, a chip),
       * which `.card-lit` does not touch.
       */}
      <span className="absolute inset-px rounded-[inherit] shadow-[inset_0_1px_0_rgb(240_226_196/0.2)]" />

      {corners &&
        CORNER_PLACEMENT.map((placement) => (
          <GiltCorner
            key={placement}
            metalId={metalId}
            armId={armId}
            // `gilt-bloom` (globals.css): the filigree glows faintly, as a
            // metal ornament under a lamp does. A drop-shadow filter, so the
            // halo follows the drawn path and not the svg's box.
            className={`gilt-bloom absolute size-5 ${placement}`}
          />
        ))}

      {children}
    </span>
  );
}
