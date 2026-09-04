import { useId } from "react";

import { GiltGradients } from "@/components/ornament/GiltFrame";

/**
 * GILT ornament kit (spec 2026-09-04 §2) - the four-point star that sits
 * beside a display name or a section title. Purely decorative: it carries no
 * text and is `aria-hidden`, so a screen reader hears the title alone.
 *
 * LUMEN (spec 2026-09-04 §5): the glint carries the kit's resting bloom
 * (`gilt-bloom`, globals.css) - a drop-shadow that follows the star's own
 * concave silhouette, which is the difference between a lit ornament and a
 * glowing square.
 *
 * The star is one path with concave flanks (each arm is a pair of cubics
 * pulled toward the centre): a straight-sided diamond reads as a bullet, the
 * concave version reads as a glint.
 */
export default function Sparkle({ className }: { readonly className?: string }) {
  const id = useId();
  const metalId = `${id}-metal`;
  const armId = `${id}-arm`;

  return (
    <svg viewBox="0 0 24 24" aria-hidden focusable="false" className={`gilt-bloom inline-block ${className ?? ""}`}>
      <defs>
        <GiltGradients metalId={metalId} armId={armId} />
      </defs>
      <path
        d="M12 1.6c.55 5.6 4.24 9.29 9.84 9.84v1.12c-5.6.55-9.29 4.24-9.84 9.84h-1.12c-.55-5.6-4.24-9.29-9.84-9.84v-1.12c5.6-.55 9.29-4.24 9.84-9.84z"
        fill={`url(#${metalId})`}
      />
    </svg>
  );
}
