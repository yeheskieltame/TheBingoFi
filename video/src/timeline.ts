/**
 * Satu sumber kebenaran untuk waktu dan tata letak film.
 *
 * Setiap scene punya jendela frame di sini, dan jalur kamera (camera/path.ts)
 * dibangun DARI angka-angka ini, bukan dari konstanta terpisah. Jadi kalau
 * satu scene diperpanjang, kamera ikut bergeser sendiri dan tidak ada lagi
 * "gambar sudah ganti tapi kamera masih di stasiun lama".
 */

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/**
 * Film ini bukan potongan-potongan terpisah: semua scene (selain hook dan
 * outro) hidup berdampingan di SATU kanvas besar, dan kamera terbang di
 * antaranya. Itu yang bikin shot "mundur jauh" di akhir terasa membayar -
 * penonton baru sadar semua yang dia lihat tadi memang satu peta.
 *
 * Ukuran dunia sengaja berbanding 2:1: cukup lebar untuk memisahkan stasiun
 * tanpa saling bocor di tepi frame, tapi masih muat utuh saat kamera mundur
 * ke skala 0.23.
 */
export const WORLD = { w: 8400, h: 4200 } as const;

/**
 * Titik pusat tiap stasiun di koordinat dunia. Konten tiap stasiun digambar
 * seukuran 1920x1080 di sekitar titik ini, jadi "scale: 1" = pas satu layar.
 */
export const AT = {
  title: { x: 4200, y: 700 },
  turn: { x: 1500, y: 2200 },
  skills: { x: 4200, y: 2200 },
  chain: { x: 7100, y: 2200 },
  social: { x: 4200, y: 3500 },
} as const;

export type Station = keyof typeof AT;

const scene = (from: number, duration: number) => ({
  from,
  duration,
  to: from + duration,
});

/*
 * Durasi dipilih dari kecepatan baca, bukan dari selera: judul pendek butuh
 * ~2.5 detik di layar, kalimat penjelas butuh ~4. Scene "turn" dan "skills"
 * paling panjang karena di situlah gameplay benar-benar dijelaskan; kalau
 * penonton cuma ingat satu hal dari video ini, harus dua itu.
 */
export const S = {
  hook: scene(0, 190),
  title: scene(190, 150),
  turn: scene(340, 330),
  skills: scene(670, 340),
  chain: scene(1010, 300),
  social: scene(1310, 280),
  reveal: scene(1590, 110),
  outro: scene(1700, 190),
} as const;

export const DURATION = S.outro.to;
