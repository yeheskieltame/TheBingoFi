"use client";

import { useState } from "react";

export interface SkillMediaProps {
  readonly imageUrl?: string;
  readonly animationUrl?: string;
  /** Used for the alt text and the initials fallback tile. */
  readonly label: string;
  /** Art slot size/shape - a small tile by default; /market uses a large panel at the head of the card. */
  readonly className?: string;
}

/**
 * Skill art slot (docs/skill-system.mdx "A premium identity per skill":
 * `image`/`animation_url` from GET /metadata/:id.json). Real assets aren't
 * dropped yet - the server returns placeholder URLs that don't resolve to
 * anything (apps/server/API.md's ASSET_BASE_URL) - so this ALWAYS assumes
 * the URL might be broken and falls back to a plain initials tile via
 * onError, never a broken image/video icon. Prefers `animation_url` (video)
 * over `image` when both are present and working, per docs/skill-system.mdx's "the
 * rarer it is, the more 'alive' the asset (static -> animated -> full
 * effect)".
 *
 * Uses plain <img>/<video> rather than next/image on purpose - the URL's
 * domain isn't known/configurable ahead of time, and next/image's
 * remotePatterns allowlist would need a real asset host to be useful.
 */
export default function SkillMedia({
  imageUrl,
  animationUrl,
  label,
  className = "h-20 w-20 shrink-0 rounded",
}: SkillMediaProps) {
  const [videoBroken, setVideoBroken] = useState(false);
  const [imageBroken, setImageBroken] = useState(false);
  const initials = label.trim().slice(0, 2).toUpperCase() || "?";

  if (animationUrl && !videoBroken) {
    return (
      <video
        src={animationUrl}
        className={`${className} bg-hall-deep object-cover object-top`}
        muted
        loop
        playsInline
        autoPlay
        aria-label={label}
        onError={() => setVideoBroken(true)}
      />
    );
  }

  if (imageUrl && !imageBroken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- external, per-skill placeholder URL: plain <img> + onError fallback, not next/image
      <img
        src={imageUrl}
        alt={label}
        className={`${className} bg-hall-deep object-cover object-top`}
        onError={() => setImageBroken(true)}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      // The art slot's own well while (or instead of) the asset loads - the
      // container adopts the hall language (spec 2026-09-04 §3's shared
      // presentational pieces); its appearance inside the match is an
      // accepted seam.
      className={`${className} flex items-center justify-center bg-hall-deep font-display text-3xl font-bold tracking-widest text-cream-muted/40`}
    >
      {initials}
    </div>
  );
}
