import React from "react";

import { C, FONT, alpha } from "../theme";

/*
 * The comic/game visual language for this film's entire NARRATIVE CHROME:
 * stamps, chapter tags, narration boxes, annotation panels.
 *
 * Why this file exists at all: the first version used rounded pills with
 * soft shadows and a semi-transparent background. That shape is WEB
 * language - it signals "this is a UI component" - and inside the video it
 * immediately reads as a generic template, not as a game. Three things set
 * it apart:
 *
 *  1. A HARD shadow with no blur. Blur = CSS elevation. A solid offset =
 *     print ink misregistered by one layer, and that's what the eye reads
 *     as print.
 *  2. A thick ink-colored border, not a semi-transparent 1px border.
 *  3. CUT corners and a SKEWED shape, not uniform radius. Uniform radius is
 *     the first thing that makes something look like a web button.
 *
 * What does NOT use this style, and that's deliberate: the board, the turn
 * pill, the NFT card, and product screenshots. Those all show the app as it
 * genuinely exists. If they were stylized too, the video would promise a
 * look the viewer won't find when they open the site.
 */

/**
 * Base comic-style surface: cut corners, ink border, hard shadow.
 *
 * Built as two layers (ink outside, fill inside) because `clip-path` also
 * clips the `border`, so the cut corners would lose their edge. The
 * ink-colored outer layer is what supplies that border. The shadow uses
 * `drop-shadow`, not `box-shadow`, because `box-shadow` is drawn on the
 * original box and would get clipped away entirely by `clip-path`.
 */
export const ComicSurface: React.FC<{
  readonly fill: string;
  readonly cut?: number;
  readonly border?: number;
  readonly shadow?: number;
  readonly halftone?: boolean;
  readonly children: React.ReactNode;
  readonly style?: React.CSSProperties;
  readonly innerStyle?: React.CSSProperties;
}> = ({ fill, cut = 18, border = 4, shadow = 9, halftone = false, children, style, innerStyle }) => {
  const clip = `polygon(0 0, calc(100% - ${cut}px) 0, 100% ${cut}px, 100% 100%, ${cut}px 100%, 0 calc(100% - ${cut}px))`;

  return (
    <div
      style={{
        background: C.ink,
        clipPath: clip,
        filter: `drop-shadow(${shadow}px ${shadow}px 0 ${C.ink})`,
        ...style,
      }}
    >
      <div
        style={{
          clipPath: clip,
          margin: border,
          backgroundColor: fill,
          /* Dot raster: print texture, not a gradient. Very subtle - it should
             be felt up close, not seen as a pattern. */
          backgroundImage: halftone ? `radial-gradient(${alpha(C.ink, 0.18)} 1.3px, transparent 1.4px)` : undefined,
          backgroundSize: halftone ? "7px 7px" : undefined,
          ...innerStyle,
        }}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * Stamp: a short fact meant to be caught at a glance ("Free to play",
 * "No betting, ever"). Skewed and tilted slightly, one by one, so the row
 * reads like stickers slapped on, not like navigation tabs.
 */
export const Stamp: React.FC<{
  readonly children: React.ReactNode;
  readonly tone?: string;
  readonly tilt?: number;
  readonly size?: number;
}> = ({ children, tone = C.frost, tilt = 0, size = 22 }) => (
  <div style={{ transform: `rotate(${tilt}deg) skewX(-9deg)` }}>
    <ComicSurface fill={tone} cut={9} border={3} shadow={6} halftone>
      <div
        style={{
          transform: "skewX(9deg)",
          padding: `${size * 0.42}px ${size * 1.35}px`,
          fontFamily: FONT.stamp,
          fontSize: size,
          lineHeight: 1,
          letterSpacing: 0.6,
          textTransform: "uppercase",
          color: C.ink,
          whiteSpace: "nowrap",
        }}
      >
        {children}
      </div>
    </ComicSurface>
  </div>
);

/**
 * Chapter tag ("01 / THE TURN"). Replaces the old kicker, which was just a
 * line plus colored text: inside a busy frame, thin colored text disappears,
 * while a solid tag still reads instantly.
 */
export const ChapterTag: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: "inline-block", transform: "skewX(-9deg)" }}>
    <ComicSurface fill={C.glacier} cut={8} border={3} shadow={6}>
      <div
        style={{
          transform: "skewX(9deg)",
          padding: "9px 22px",
          fontFamily: FONT.stamp,
          fontSize: 20,
          lineHeight: 1,
          letterSpacing: 1,
          textTransform: "uppercase",
          color: C.ink,
          whiteSpace: "nowrap",
        }}
      >
        {children}
      </div>
    </ComicSurface>
  </div>
);

/**
 * Panel: narration and annotation boxes.
 *
 * Fill is LIGHT with ink text, like a narration box in an actual comic -
 * not a dark box with an ink border. The first attempt used a dark fill and
 * it vanished: the ink border was darker than the film's background, so no
 * edge was visible and all that was left was floating text. A light box
 * also stays readable over a busy board or NFT artwork.
 *
 * Upright, not skewed: the tilt that works well for a three-word stamp
 * actually slows down reading a full sentence.
 */
export const ComicPanel: React.FC<{
  readonly children: React.ReactNode;
  readonly fill?: string;
  readonly accent?: string;
  readonly style?: React.CSSProperties;
}> = ({ children, fill = C.snow, accent, style }) => (
  <ComicSurface fill={fill} cut={20} border={4} shadow={10} style={style}>
    <div style={{ display: "flex" }}>
      {accent !== undefined && <div style={{ width: 12, background: accent, flexShrink: 0 }} />}
      <div style={{ flex: 1 }}>{children}</div>
    </div>
  </ComicSurface>
);

/**
 * Comic panel frame for images (product screenshots). Square, no cut
 * corners: cutting a screenshot's corners would eat into the app UI that is
 * precisely what's being proven to exist.
 */
export const ComicFrame: React.FC<{
  readonly children: React.ReactNode;
  readonly style?: React.CSSProperties;
}> = ({ children, style }) => (
  <div
    style={{
      border: `5px solid ${C.ink}`,
      boxShadow: `12px 12px 0 ${C.ink}`,
      background: C.ink,
      lineHeight: 0,
      ...style,
    }}
  >
    {children}
  </div>
);

/**
 * Speed lines radiating from the center: comic-panel language for
 * "something just happened". Used once, at the moment the numbers freeze.
 */
export const SpeedLines: React.FC<{
  readonly progress: number;
  readonly count?: number;
  readonly color?: string;
}> = ({ progress, count = 34, color = C.frost }) => {
  if (progress <= 0 || progress >= 1) return null;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: Math.sin(progress * Math.PI),
        pointerEvents: "none",
      }}
    >
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * 360 + i * 0.7;
        /* Lines grow OUTWARD from the center: their base moves back over time,
           so it reads as energy being thrown outward, not the image scaling up. */
        const inset = 220 + progress * 620;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: 300 + (i % 5) * 90,
              height: i % 3 === 0 ? 5 : 3,
              background: `linear-gradient(90deg, transparent, ${alpha(color, 0.75)})`,
              transformOrigin: "0 50%",
              transform: `rotate(${angle}deg) translateX(${inset}px)`,
            }}
          />
        );
      })}
    </div>
  );
};
