import type { ReactNode } from "react";

export interface EditorialSectionProps {
  readonly id: string;
  readonly title: string;
  /** Centres the heading. */
  readonly centered?: boolean;
  /** Extra classes on the `<section>`, e.g. `min-h-screen`. */
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * The shell every content section below the hero is built on: a display
 * `<h2>` and the section's own body. Sections are separated by the
 * illustrated dividers between them (page.tsx), not by a rule — one editorial
 * grammar on the page's flat `#DADADA` ground.
 *
 * `scroll-mt-24` keeps the curtain menu's anchors clear of the fixed bar.
 */
export function EditorialSection({ id, title, centered = false, className = "", children }: EditorialSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`relative scroll-mt-24 bg-[#DADADA] px-6 py-20 text-black md:px-12 md:py-28 lg:px-16 ${className}`}
    >
      <h2
        id={`${id}-title`}
        className={`display-heading max-w-5xl text-[9vw] font-black uppercase leading-[0.9] tracking-[-0.03em] text-black md:text-[5vw] ${centered ? "mx-auto text-center" : ""}`}
      >
        {title}
      </h2>
      <div className="mt-10 md:mt-14">{children}</div>
    </section>
  );
}
