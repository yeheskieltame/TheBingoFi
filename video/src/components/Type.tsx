import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

import { C, FONT, alpha } from "../theme";

/**
 * Standard "enter" wrapper: rises slightly while fading in.
 *
 * Uses spring, not linear interpolate, because text that stops abruptly
 * reads as a PowerPoint slide. High damping (200) is deliberate: enough to
 * give it weight, without a bounce that makes the eye chase text that hasn't
 * settled yet.
 */
export const Reveal: React.FC<{
  delay?: number;
  y?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ delay = 0, y = 26, children, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = spring({ frame: frame - delay, fps, config: { damping: 200, mass: 0.7 } });

  return (
    <div
      style={{
        opacity: t,
        transform: `translateY(${interpolate(t, [0, 1], [y, 0])}px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const Title: React.FC<{
  children: React.ReactNode;
  size?: number;
  color?: string;
}> = ({ children, size = 92, color = C.frost }) => (
  <h1
    style={{
      margin: 0,
      fontFamily: FONT.display,
      fontWeight: 800,
      fontSize: size,
      lineHeight: 1.03,
      letterSpacing: -1.5,
      color,
      textShadow: `0 18px 60px ${alpha(C.night, 0.75)}`,
    }}
  >
    {children}
  </h1>
);

export const Body: React.FC<{
  children: React.ReactNode;
  size?: number;
  width?: number;
  color?: string;
}> = ({ children, size = 30, width = 720, color = C.ice }) => (
  <p
    style={{
      margin: 0,
      fontFamily: FONT.body,
      fontWeight: 600,
      fontSize: size,
      lineHeight: 1.5,
      maxWidth: width,
      color,
    }}
  >
    {children}
  </p>
);

/*
 * The old `Kicker` and `Chip` were removed from here rather than fixed.
 *
 * Both were rounded pills with a semi-transparent background and a thin
 * border - a web-component shape. Inside the video it reads as a generic
 * template, not as a game. Their replacement is `ChapterTag` and `Stamp` in
 * components/Comic.tsx, complete with the reasoning.
 */
