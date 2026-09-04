import { useId } from "react";

import { GiltGradients } from "@/components/ornament/GiltFrame";

/**
 * GILT ornament kit (spec 2026-09-04 §2) - the ornate primary action: a
 * plaque with a gilt-gradient edge, an angled chevron finial at each end and
 * a tracked `font-regal` caps label.
 *
 * NON-BREAKING BY CONSTRUCTION: it renders whatever element the caller passes
 * as `as` (default `button`) and forwards every remaining prop to it, so a
 * `<Link href>` stays a link with its prefetch, a `<button onClick disabled>`
 * stays a button with its handler and disabled semantics, and the accessible
 * name still comes from the caller's own children. The ornament is markup
 * around that element's label, never a replacement for it.
 *
 * Gold stays FRAME here, not fill: the plaque body is the launcher's own dark
 * card metal (`--gradient-plaque`), the gold is the edge, the finials and the
 * lettering.
 */

type GiltButtonProps<T extends React.ElementType> = {
  /** The element to render - `button` (default), `Link`, `a`, ... */
  readonly as?: T;
  readonly children: React.ReactNode;
  readonly className?: string;
} & Omit<React.ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

/**
 * One end-cap: a chevron pointing outward with a small lozenge at its tip.
 * Mirrored for the right-hand end by the button (`-scale-x-100`), so the pair
 * is drawn from a single 12x18 path set.
 *
 * MIDNIGHT: 2 units of stroke, up from 1.5, matching the thickening the rest
 * of the kit took - the finials frame the launcher's showcase action and were
 * the lightest metal on it.
 */
function ChevronFinial({ metalId, className }: { readonly metalId: string; readonly className?: string }) {
  return (
    <svg viewBox="0 0 12 18" fill="none" aria-hidden focusable="false" className={`gilt-bloom ${className ?? ""}`}>
      <path d="M10.4 3.1 5.2 9l5.2 5.9" stroke={`url(#${metalId})`} strokeWidth="2" strokeLinecap="round" />
      <path d="M2.9 6.6 5.3 9l-2.4 2.4L0.5 9z" fill={`url(#${metalId})`} />
    </svg>
  );
}

export default function GiltButton<T extends React.ElementType = "button">({
  as,
  children,
  className,
  ...rest
}: GiltButtonProps<T>) {
  const Component = (as ?? "button") as React.ElementType;
  const id = useId();
  const metalId = `${id}-metal`;
  const armId = `${id}-arm`;

  return (
    <Component
      {...rest}
      // LUMEN (spec 2026-09-04 §5): the resting gold glow and its hover step
      // now live on `.gilt-plaque` itself (globals.css), which is why the
      // `shadow-[var(--shadow-gilt)]` utility that used to sit here is gone -
      // a Tailwind `shadow-*` class wins the cascade and would have erased
      // the plaque's whole lit-bevel + aura + elevation stack.
      className={`gilt-plaque group relative inline-flex items-center justify-center gap-3 rounded-full px-5 py-2.5 font-regal text-sm font-bold uppercase tracking-[0.18em] text-gold-bright transition-[filter,box-shadow] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 ${className ?? ""}`}
    >
      <svg width="0" height="0" aria-hidden focusable="false" className="absolute">
        <defs>
          <GiltGradients metalId={metalId} armId={armId} />
        </defs>
      </svg>
      <ChevronFinial metalId={metalId} className="h-4 w-2.5 shrink-0" />
      {/* The label keeps whatever the caller passed - text, an icon + text, a count. */}
      <span className="min-w-0">{children}</span>
      <ChevronFinial metalId={metalId} className="h-4 w-2.5 shrink-0 -scale-x-100" />
    </Component>
  );
}
