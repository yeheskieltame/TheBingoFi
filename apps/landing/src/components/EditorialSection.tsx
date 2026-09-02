import type { ReactNode } from "react";

export interface EditorialSectionProps {
  readonly id: string;
  /** The section's nav label, set as the eyebrow above the display heading. */
  readonly label: string;
  readonly title: string;
  readonly children: ReactNode;
}

/**
 * The shell every content section below the hero is built on: a hairline, an
 * eyebrow, a display `<h2>`, and the section's own body — one editorial
 * grammar on the page's night ground (phase plan, Adaptation 6; repainted for
 * the night theme in Phase 7b).
 *
 * Transparent, not its own opaque tile (Phase 7b revision 2 dropped
 * `.night-ground`): the layout's fixed night-sky photo is the one sky behind
 * every section, so a section's own background would only cut it up into
 * repeating tiles instead of letting it run the length of the page.
 *
 * The eyebrow is the section's nav label, never a number: the five sections
 * are a table of contents, not a sequence, and numbering them would promise an
 * order that reading them does not need. (Inside `HowToPlay` the three steps
 * ARE a sequence, and they are numbered.)
 *
 * `scroll-mt-24` keeps the curtain menu's anchors clear of the fixed bar.
 */
export function EditorialSection({ id, label, title, children }: EditorialSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="relative scroll-mt-24 px-6 py-20 text-[#e9e4d6] md:px-12 md:py-28 lg:px-16"
    >
      <div className="mb-10 h-px w-full bg-white/10" />
      <p className="microlabel mb-5 text-[11px] uppercase tracking-[0.25em] text-white/60">{label}</p>
      <h2
        id={`${id}-title`}
        className="display-heading max-w-5xl text-[9vw] font-black uppercase leading-[0.9] tracking-[-0.03em] text-[#e9e4d6] md:text-[5vw]"
      >
        {title}
      </h2>
      <div className="mt-10 md:mt-14">{children}</div>
    </section>
  );
}
