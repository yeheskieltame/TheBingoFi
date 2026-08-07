import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";

import { HEIGHT, WIDTH, WORLD } from "../timeline";
import { CAMERA, type CamKey } from "./path";

/** Ease standar film ini: berangkat dan mendarat pelan, cepat di tengah. */
const EASE = Easing.bezier(0.62, 0, 0.32, 1);

interface CamState {
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

/**
 * Mencari posisi kamera di frame tertentu.
 *
 * Yang penting di sini: SKALA diinterpolasi di ruang logaritmik, bukan linier.
 * Zoom itu perkalian, bukan penjumlahan - perjalanan 0.25 -> 1.0 yang
 * diinterpolasi linier menghabiskan separuh durasinya di antara 0.6 dan 1.0,
 * jadi awalnya terasa melesat lalu mendadak seperti tersangkut. Di ruang log,
 * "menggandakan ukuran" makan waktu sama di mana pun rentangnya, dan itulah
 * yang dibaca mata sebagai kecepatan zoom yang tetap.
 */
export const cameraAt = (frame: number, keys: readonly CamKey[] = CAMERA): CamState => {
  const first = keys[0];
  if (!first) throw new Error("jalur kamera kosong");
  if (frame <= first.f) return { x: first.x, y: first.y, s: first.s };

  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (!a || !b) break;
    if (frame > b.f) continue;

    const range: [number, number] = [a.f, b.f];
    const opts = { easing: EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
    return {
      x: interpolate(frame, range, [a.x, b.x], opts),
      y: interpolate(frame, range, [a.y, b.y], opts),
      s: Math.exp(interpolate(frame, range, [Math.log(a.s), Math.log(b.s)], opts)),
    };
  }

  const last = keys[keys.length - 1];
  if (!last) throw new Error("jalur kamera kosong");
  return { x: last.x, y: last.y, s: last.s };
};

/**
 * Kanvas dunia + kamera. Anak-anaknya dipasang pada koordinat dunia absolut
 * (lihat `Station`), dan komponen ini yang menggeser serta menskalakan
 * seluruh dunia supaya titik yang dituju kamera jatuh di tengah frame.
 *
 * Urutan transform-nya penting dan tidak boleh dibalik: geser ke tengah layar
 * dulu, baru skala, baru geser ke titik dunia. Kalau skala ditaruh terakhir,
 * ia ikut menskalakan pergeseran dan kamera meleset makin jauh makin dalam.
 */
export const Camera: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const frame = useCurrentFrame();
  const { x, y, s } = cameraAt(frame);

  /*
   * Getar halus ala kamera tangan. Amplitudonya dibagi skala supaya besarnya
   * tetap sama di layar: tanpa itu, saat kamera mundur jauh getarannya jadi
   * lompatan ratusan piksel dunia.
   */
  const driftX = (Math.sin(frame / 57) * 5) / s;
  const driftY = (Math.cos(frame / 41) * 4) / s;

  return (
    <div style={{ position: "absolute", width: WIDTH, height: HEIGHT, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          width: WORLD.w,
          height: WORLD.h,
          transformOrigin: "0 0",
          transform: `translate(${WIDTH / 2}px, ${HEIGHT / 2}px) scale(${s}) translate(${-(x + driftX)}px, ${-(y + driftY)}px)`,
          willChange: "transform",
        }}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * Menempatkan satu blok konten seukuran layar (1920x1080) berpusat di titik
 * dunia tertentu. Semua scene memakai ini supaya "scale: 1" di jalur kamera
 * benar-benar berarti "pas satu layar penuh".
 */
export const Station: React.FC<{
  at: { x: number; y: number };
  children: React.ReactNode;
}> = ({ at, children }) => (
  <div
    style={{
      position: "absolute",
      left: at.x - WIDTH / 2,
      top: at.y - HEIGHT / 2,
      width: WIDTH,
      height: HEIGHT,
    }}
  >
    {children}
  </div>
);
