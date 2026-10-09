import type { ReactNode } from "react";

export interface PageHeaderProps {
  /** 10px tracked uppercase micro-label - the context/section this page sits in. */
  readonly label: string;
  /** The page's own name, rendered as its single `h1`. */
  readonly title: string;
  /** Optional right-side slot for the page's primary action (a link or button). */
  readonly action?: ReactNode;
  /** Optional supporting line under the title (a one-sentence subtitle, not a body). */
  readonly children?: ReactNode;
}

/**
 * The one header pattern every content surface shares (wave 2 spec §2):
 * a 10px tracked uppercase micro-label over a `font-regal` display title
 * (GILT, spec 2026-09-04 §3), plus an optional right-side action - the same
 * vocabulary Home's `home/HomeCard`
 * and `home/PlayerBanner` already print their micro-labels in, so /market,
 * /clubhouse, /daily and /profile read as one product rather than four
 * separately designed pages.
 *
 * Presentational only: no hooks, no data, no locale read - every string is
 * passed in already localized by the page.
 *
 * /quests deliberately does NOT use this: its "system window" (double frame +
 * corner brackets) is game UI, and flattening it into the shared header
 * would cost the one surface that reads as an in-game panel.
 */
export default function PageHeader({ label, title, action, children }: PageHeaderProps) {
  return (
    <header className="mb-6 space-y-2">
      {/* The action sits on the TITLE's baseline, not the subtitle's, so a
          page with a supporting line does not push its button half a block
          down the page. */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-1">
          <p className="font-game text-sm uppercase tracking-[0.25em] text-[#9fb4ff]">{label}</p>
          {/* Every launcher page title is a lobby game title (globals.css `.title-game`). */}
          <h1 className="title-game text-4xl uppercase leading-[1.05] sm:text-5xl">{title}</h1>
        </div>
        {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
      </div>
      {children ? <div className="max-w-prose text-sm leading-relaxed text-cream-muted">{children}</div> : null}
    </header>
  );
}
