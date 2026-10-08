"use client";

import Image from "next/image";
import type { ButtonHTMLAttributes } from "react";
import { LuSparkle } from "react-icons/lu";

import type { BoardSkin } from "@/lib/boardSkins";

/** idle: nothing to do. live: clickable now. target: a skill/drag may land here. picked: chosen. */
export type TileTone = "idle" | "live" | "target" | "picked";

export interface Tile3DProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  readonly number: number;
  readonly tone: TileTone;
  /** Shows the gold back face (the cell is daubed). */
  readonly marked?: boolean;
  /** Owned-skill artwork behind the number - cosmetic only, see lib/boardSkins.ts. */
  readonly skin?: BoardSkin;
}

/** Number legibility over arbitrary artwork is non-negotiable: a dark drop shadow plus a soft glow. */
const SKIN_TEXT_SHADOW = "[text-shadow:0_1px_2px_rgba(0,0,0,0.85),0_0_6px_rgba(0,0,0,0.6)]";

/** Volume slices between the faces (globals.css .tile3d-front/back sit at +-4px). */
const SLICES = [-2, 0, 2];

/**
 * Dumb: one board cell as a thick 3D token (globals.css `.tile3d`). The
 * front face carries the number; marking flips it to the gold back face.
 * Only the front face is in the accessibility tree, so a cell reads as its
 * number once.
 */
export default function Tile3D({ number, tone, marked = false, skin, className = "", ...button }: Tile3DProps) {
  return (
    <button
      type="button"
      {...button}
      data-tone={tone}
      data-marked={marked}
      className={`tile3d group relative block aspect-square w-full font-display text-base font-bold sm:text-lg ${className}`}
    >
      <span className="tile3d-body">
        {SLICES.map((z) => (
          <span key={z} aria-hidden className="tile3d-slice" style={{ transform: `translateZ(${z}px)` }} />
        ))}
        <span className="tile3d-face tile3d-front">
          {skin && <SkinLayer skin={skin} scrim="bg-hall-deep/55" />}
          <span className={skin ? `relative z-10 text-cream ${SKIN_TEXT_SHADOW}` : undefined}>{number}</span>
        </span>
        <span aria-hidden className="tile3d-face tile3d-back">
          {skin && <SkinLayer skin={skin} scrim="bg-gold/70" />}
          <span className="relative z-10">{number}</span>
        </span>
      </span>
    </button>
  );
}

function SkinLayer({ skin, scrim }: { readonly skin: BoardSkin; readonly scrim: string }) {
  return (
    <>
      <Image src={skin.imageUrl} alt="" fill sizes="80px" className="object-cover" />
      <span aria-hidden className={`absolute inset-0 ${scrim}`} />
      <LuSparkle aria-hidden className="absolute right-1 top-1 z-20 size-2.5 text-white/85 drop-shadow sm:size-3" />
    </>
  );
}
