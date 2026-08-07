/**
 * Palet film = palet frontend, disalin dari `web/src/app/globals.css`.
 * Kalau tema web berubah, ubah di sini juga supaya video tidak pelan-pelan
 * jadi produk yang kelihatan beda dari aplikasinya.
 */
export const C = {
  /** Frame malam bersalju, sewarna border art di bg.webp. */
  night: "#070c14",
  nightSoft: "#0e1520",

  /** Permukaan salju: kartu, sel board, panel. */
  frost: "#f8fbff",
  snow: "#e8f1fb",
  ice: "#cbdff2",
  iceLine: "#b3cfe8",

  /** Aksi & aksen (biru gletser). */
  glacier: "#3a7cb8",
  glacierDeep: "#1d4d7d",
  glacierInk: "#0d2942",

  /** Aksen "interrupt", dipakai persis seperti banner Nullify di web. */
  amber: "#fbbf24",
} as const;

/** Alpha helper supaya tidak menyebar string rgba() ajaib di seluruh scene. */
export const alpha = (hex: string, a: number): string => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/*
 * Font yang sama persis dengan yang dimuat `web/src/app/layout.tsx`: Baloo 2
 * untuk display, Nunito untuk teks, Geist Mono untuk yang memang harus
 * monospace (alamat kontrak). Dimuat lewat @remotion/google-fonts, bukan
 * lewat <link>, supaya render tidak pernah mulai sebelum font siap - kalau
 * tidak, beberapa frame pertama keluar dengan font pengganti dan hasilnya
 * kelihatan seperti kedipan di video jadi.
 */
import { loadFont as loadDisplay } from "@remotion/google-fonts/Baloo2";
import { loadFont as loadBody } from "@remotion/google-fonts/Nunito";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";

/*
 * Berat dan subset dibatasi ke yang benar-benar dipakai. Tanpa ini, satu font
 * saja menarik 100+ file (semua berat, semua alfabet) di SETIAP frame yang
 * dirender - hanya menambah waktu render, tanpa mengubah satu piksel pun.
 */
export const FONT = {
  display: loadDisplay("normal", { weights: ["700", "800"], subsets: ["latin"] }).fontFamily,
  body: loadBody("normal", { weights: ["600", "700"], subsets: ["latin"] }).fontFamily,
  mono: loadMono("normal", { weights: ["500", "600"], subsets: ["latin"] }).fontFamily,
} as const;
