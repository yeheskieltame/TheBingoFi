import { AT, S, WORLD, type Station } from "../timeline";

/** Satu keyframe kamera: titik dunia yang dipusatkan + skala zoom. */
export interface CamKey {
  readonly f: number;
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

/**
 * Perpindahan antar stasiun. Kamera TIDAK meluncur lurus dengan skala tetap:
 * ia mundur dulu di tengah jalan lalu masuk lagi.
 *
 * Alasannya bukan gaya-gayaan. Pan lurus pada skala 1 melintasi ribuan piksel
 * dunia dalam dua detik bikin gambar kabur dan penonton kehilangan orientasi:
 * ia tidak tahu baru pindah ke mana. Dengan mundur sebentar, peta terlihat,
 * hubungan antar bagian kebaca, lalu ia dituntun masuk ke tujuan berikutnya.
 *
 * Sengaja TIDAK memancarkan keyframe pembuka: titik berangkat diwarisi dari
 * key terakhir sebelum ini. Kalau ia memancarkan key sendiri di frame `start`,
 * akan ada dua key di frame yang sama dan kamera meloncat satu frame sebelum
 * mulai bergerak.
 */
const travel = (from: Station, to: Station, start: number, end: number, minScale = 0.5): CamKey[] => {
  const a = AT[from];
  const b = AT[to];
  return [
    { f: Math.round((start + end) / 2), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, s: minScale },
    { f: end, x: b.x, y: b.y, s: 1 },
  ];
};

/**
 * Skala saat kamera mundur penuh di scene `reveal`. Dihitung, bukan ditebak:
 * harus cukup kecil supaya SELURUH lebar dunia muat di frame 1920px, dengan
 * sedikit napas di kiri-kanan.
 */
export const WORLD_SCALE = 1920 / (WORLD.w * 1.02);

export const CAMERA: readonly CamKey[] = [
  // Hook masih menutupi layar; kamera sudah "di dalam" logo dan menarik mundur,
  // jadi begitu hook memudar gerakannya sudah jalan, bukan baru mulai.
  { f: 0, x: AT.title.x, y: AT.title.y, s: 2.3 },
  { f: S.hook.to - 40, x: AT.title.x, y: AT.title.y, s: 1.32 },
  { f: S.title.from, x: AT.title.x, y: AT.title.y, s: 1 },
  // Dorongan pelan selama judul di layar supaya frame tidak pernah benar-benar mati.
  { f: S.title.to, x: AT.title.x + 26, y: AT.title.y, s: 1.05 },

  ...travel("title", "turn", S.title.to, S.turn.from + 130, 0.44),

  // Masuk ke board tepat saat kursor mengklik sel: pembesarannya yang bikin
  // satu klik terasa seperti keputusan, bukan animasi latar.
  // +164 pada y = titik tengah BOARD di dalam stasiun (lihat TurnScene), bukan
  // titik tengah stasiun - kalau memusat ke stasiun, board keluar frame bawah.
  { f: S.turn.from + 175, x: AT.turn.x, y: AT.turn.y + 164, s: 1.42 },
  { f: S.turn.from + 235, x: AT.turn.x, y: AT.turn.y + 164, s: 1.42 },
  // Mundur lagi tepat sebelum lawan memanggil: beat "satu panggilan kena semua
  // board" butuh panel pemain di kanan ikut terlihat, dan pada 1.42 ia terpotong.
  { f: S.turn.from + 285, x: AT.turn.x, y: AT.turn.y + 40, s: 1.03 },
  { f: S.turn.to, x: AT.turn.x, y: AT.turn.y + 20, s: 1 },

  ...travel("turn", "skills", S.turn.to, S.skills.from + 120, 0.5),

  // Lima kartu skill lebih lebar dari satu layar, jadi kamera menggeser pelan
  // melewatinya. Kartu tidak "muncul", ia DIDATANGI - beda rasanya.
  // Offset di bawah dihitung dari tata letak baris kartu di SkillsScene
  // (baris 2360px, lebih lebar dari layar): berhenti di pasangan kartu 1-2,
  // lalu menggeser ke kartu 3-4.
  { f: S.skills.from + 130, x: AT.skills.x - 735, y: AT.skills.y, s: 1.02 },
  { f: S.skills.from + 265, x: AT.skills.x + 245, y: AT.skills.y, s: 1.02 },
  // Punch ke Nullify + anotasi counterplay di ujung kanan baris. Counterplay
  // adalah poin desain yang paling perlu diingat (ia yang bikin skill berbayar
  // bukan pay-to-win), jadi ia dapat close-up sendiri.
  { f: S.skills.to, x: AT.skills.x + 1255, y: AT.skills.y + 20, s: 1.42 },

  ...travel("skills", "chain", S.skills.to, S.chain.from + 100, 0.46),

  { f: S.chain.to - 90, x: AT.chain.x, y: AT.chain.y, s: 1 },
  // Turun pelan ke baris alamat kontrak di bagian bawah diagram.
  { f: S.chain.to, x: AT.chain.x, y: AT.chain.y + 150, s: 1.16 },

  ...travel("chain", "social", S.chain.to, S.social.from + 110, 0.42),

  { f: S.social.to, x: AT.social.x, y: AT.social.y + 30, s: 1.01 },

  // Bayarannya: mundur sampai seluruh perjalanan tadi terlihat sekaligus.
  { f: S.reveal.to, x: WORLD.w / 2, y: WORLD.h / 2 + 60, s: WORLD_SCALE },
  // Lalu menembus balik ke logo untuk kartu penutup.
  { f: S.outro.from + 55, x: AT.title.x, y: AT.title.y, s: 1.9 },
  { f: S.outro.to, x: AT.title.x, y: AT.title.y, s: 2.15 },
];
