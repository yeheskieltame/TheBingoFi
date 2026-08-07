import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

import { C, FONT, alpha } from "../theme";

/**
 * Pembungkus "masuk" standar: naik sedikit sambil memudar masuk.
 *
 * Pakai spring, bukan interpolate linier, karena teks yang berhenti mendadak
 * terbaca sebagai slide PowerPoint. Damping tinggi (200) sengaja: cukup untuk
 * memberi bobot, tanpa pantulan yang bikin mata mengejar teks yang belum diam.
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

/** Label bab kecil di atas judul. Meniru chip uppercase di UI web. */
export const Kicker: React.FC<{ children: React.ReactNode; tone?: string }> = ({
  children,
  tone = C.glacier,
}) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 12,
      fontFamily: FONT.display,
      fontSize: 22,
      fontWeight: 700,
      letterSpacing: 4,
      textTransform: "uppercase",
      color: tone,
    }}
  >
    <span style={{ width: 36, height: 3, borderRadius: 2, background: tone }} />
    {children}
  </div>
);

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

/** Chip kecil, dipakai untuk fakta pendek (charge, rarity, angka). */
export const Chip: React.FC<{
  children: React.ReactNode;
  tone?: string;
  solid?: boolean;
}> = ({ children, tone = C.ice, solid = false }) => (
  <span
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 8,
      padding: "9px 18px",
      borderRadius: 999,
      fontFamily: FONT.display,
      fontSize: 20,
      fontWeight: 700,
      letterSpacing: 0.4,
      color: solid ? C.glacierInk : tone,
      background: solid ? tone : alpha(tone, 0.12),
      border: `1.5px solid ${alpha(tone, solid ? 1 : 0.35)}`,
      whiteSpace: "nowrap",
    }}
  >
    {children}
  </span>
);
