import React from "react";

import { C, alpha } from "../theme";

/**
 * Logo digambar ulang sebagai kotak, bukan dipasang sebagai PNG.
 *
 * Sebabnya scene hook: sembilan kotak itu harus bisa dianimasikan satu per
 * satu (angka yang berhamburan mengendap jadi logo). PNG cuma bisa memudar.
 * Bentuknya identik dengan assets/logo.png - grid 3x3, lima kotak menyala di
 * pola diagonal-silang, empat kotak gelap.
 */

/** Sel mana yang menyala di grid 3x3, urut baris. */
export const LOGO_ON: readonly boolean[] = [true, false, true, false, true, false, true, false, true];

/** Sudut membulat tiap sel; sudut luar logo lebih tumpul, persis seperti aslinya. */
const RADIUS = [
  "44% 18% 18% 18%",
  "18%",
  "18% 44% 18% 18%",
  "18%",
  "18%",
  "18%",
  "18% 18% 18% 44%",
  "18%",
  "18% 18% 44% 18%",
];

export const LogoMark: React.FC<{
  readonly size?: number;
  /** Opasitas per sel, dipakai hook untuk menyalakan kotak satu per satu. */
  readonly cells?: readonly number[];
  readonly glow?: number;
}> = ({ size = 220, cells, glow = 1 }) => {
  const gap = size * 0.055;
  const cell = (size - gap * 2) / 3;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(3, ${cell}px)`,
        gap,
        filter: glow > 0 ? `drop-shadow(0 0 ${28 * glow}px ${alpha(C.glacier, 0.55 * glow)})` : undefined,
      }}
    >
      {LOGO_ON.map((on, i) => (
        <div
          key={i}
          style={{
            width: cell,
            height: cell,
            borderRadius: RADIUS[i],
            background: on ? C.glacier : alpha(C.frost, 0.05),
            border: on ? "none" : `1px solid ${alpha(C.frost, 0.08)}`,
            opacity: cells?.[i] ?? 1,
          }}
        />
      ))}
    </div>
  );
};

export const Wordmark: React.FC<{ readonly size?: number }> = ({ size = 92 }) => (
  <span
    style={{
      fontFamily: '"Baloo 2", system-ui, sans-serif',
      fontWeight: 800,
      fontSize: size,
      letterSpacing: -1.5,
      color: C.frost,
      lineHeight: 1,
    }}
  >
    TheBingoFi
  </span>
);
