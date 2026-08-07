import React from "react";

import { C, FONT, alpha } from "../theme";

/*
 * Bahasa visual komik/game untuk seluruh CHROME NARATIF film ini: stempel,
 * tag bab, kotak narasi, panel anotasi.
 *
 * Kenapa ada file ini sama sekali: versi pertama memakai pil membulat dengan
 * bayangan lembut dan latar semi-transparan. Bentuk itu bahasa WEB - ia sinyal
 * "ini komponen UI" - dan di dalam video ia langsung terbaca sebagai template
 * generik, bukan sebagai game. Tiga hal yang membedakannya:
 *
 *  1. Bayangan KERAS tanpa blur. Blur = elevation CSS. Offset padat = tinta
 *     cetak yang meleset satu lapis, dan itu yang dibaca mata sebagai cetakan.
 *  2. Garis tepi tebal berwarna tinta, bukan border 1px semi-transparan.
 *  3. Sudut TERPOTONG dan bentuk MIRING, bukan radius seragam. Radius seragam
 *     adalah hal pertama yang bikin sesuatu terlihat seperti tombol web.
 *
 * Yang TIDAK memakai gaya ini, dan itu disengaja: board, pil giliran, kartu
 * NFT, dan screenshot produk. Semua itu menampilkan aplikasi yang sungguhan
 * ada. Kalau ikut digayakan, video jadi menjanjikan tampilan yang tidak akan
 * ditemukan penonton saat membuka situsnya.
 */

/**
 * Permukaan dasar bergaya komik: sudut terpotong, garis tinta, bayangan keras.
 *
 * Dibuat berlapis dua (tinta di luar, isi di dalam) karena `clip-path` ikut
 * memotong `border`, jadi sudut potongnya akan kehilangan garis tepi. Lapisan
 * luar yang berwarna tinta itulah garis tepinya. Bayangannya pakai
 * `drop-shadow`, bukan `box-shadow`, karena `box-shadow` digambar pada kotak
 * asli dan akan terpotong habis oleh `clip-path`.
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
          /* Raster titik: tekstur cetak, bukan gradien. Sangat samar - ia harus
             terasa saat dilihat dekat, bukan terlihat sebagai pola. */
          backgroundImage: halftone
            ? `radial-gradient(${alpha(C.ink, 0.18)} 1.3px, transparent 1.4px)`
            : undefined,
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
 * Stempel: fakta pendek yang harus tertangkap sekilas ("Free to play",
 * "No betting, ever"). Miring dan dimiringkan sedikit satu per satu supaya
 * deretannya terbaca seperti stiker yang ditempel, bukan seperti tab navigasi.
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
 * Tag bab ("01 / THE TURN"). Menggantikan kicker versi lama yang cuma garis
 * plus teks berwarna: di dalam frame yang ramai, teks tipis berwarna hilang,
 * sementara tag padat tetap terbaca sekejap.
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
 * Panel: kotak narasi dan anotasi.
 *
 * Isinya TERANG dengan teks tinta, seperti kotak narasi di komik sungguhan -
 * bukan kotak gelap bergaris tinta. Percobaan pertama memakai isi gelap dan
 * hasilnya hilang: garis tintanya lebih gelap daripada latar film, jadi tidak
 * ada tepi yang terlihat dan yang tersisa cuma teks mengambang. Kotak terang
 * juga tetap terbaca di atas board dan artwork NFT yang ramai.
 *
 * Tegak, tidak dimiringkan: kemiringan yang bagus untuk stempel tiga kata
 * justru memperlambat membaca satu kalimat penuh.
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
 * Bingkai panel komik untuk gambar (screenshot produk). Persegi, tanpa sudut
 * potong: memotong sudut screenshot akan memakan UI aplikasi yang justru
 * sedang dibuktikan keberadaannya.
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
 * Garis kecepatan yang memancar dari tengah: bahasa panel komik untuk
 * "sesuatu baru saja terjadi". Dipakai sekali, di detik angka-angka membeku.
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
        /* Garis tumbuh KE LUAR dari tengah: pangkalnya mundur seiring waktu,
           jadi kesannya energi terlempar keluar, bukan gambar yang membesar. */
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
