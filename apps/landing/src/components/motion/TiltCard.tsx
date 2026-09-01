import type { ReactNode } from "react";

export interface TiltCardProps {
  readonly children: ReactNode;
  /** Layout classes for the wrapper; the card itself styles its own surface. */
  readonly className?: string;
  /**
   * Kept so the skill deck's call site is unchanged until Task 3 removes both.
   * Nothing reads it any more — see the note below.
   */
  readonly disabled?: boolean;
}

/**
 * A plain wrapper, temporarily.
 *
 * Phase 6's pointer parallax lived here and was the landing's last use of the
 * `motion` package. OBSIDIAN has no tilt and no 3D cards (phase plan,
 * "Restraint"), so the effect is gone and the dependency with it; the component
 * survives one more task only because `Modes`, `Social` and `SkillCarousel`
 * still mount it, and Task 3 deletes all four together.
 */
export function TiltCard({ children, className = "" }: TiltCardProps) {
  return <div className={className}>{children}</div>;
}
