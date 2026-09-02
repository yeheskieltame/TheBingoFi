import type { ReactNode } from "react";

import { Reveal } from "@/components/motion/Reveal";

export interface SectionProps {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly children: ReactNode;
}

/**
 * Shared section wrapper used by every content section below the hero: a
 * labelled landmark (`aria-labelledby` points at the heading it wraps), a
 * `<h2>`, an optional subtitle, and the section's own content — all inside
 * one centered, padded container so every section lines up the same way.
 *
 * The content is wrapped in `Reveal`, the page's one scroll animation: it
 * fades and rises once as the section arrives. `Reveal` is a client leaf and
 * this component stays a Server Component; the heading rides inside the
 * reveal so the whole block moves as one object rather than in two beats.
 */
export function Section({ id, title, subtitle, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <h2 id={`${id}-title`} className="font-display text-2xl font-bold tracking-tight text-frost sm:text-3xl">
            {title}
          </h2>
          {subtitle && <p className="mt-3 max-w-2xl text-ice/80">{subtitle}</p>}
          <div className="mt-10">{children}</div>
        </Reveal>
      </div>
    </section>
  );
}
