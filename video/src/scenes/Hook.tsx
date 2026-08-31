import React from "react";
import { interpolate, random, useCurrentFrame } from "remotion";

import { SpeedLines } from "../components/Comic";
import { LOGO_ON, LogoMark } from "../components/Logo";
import { C, FONT, alpha } from "../theme";
import { HEIGHT, S, WIDTH } from "../timeline";

/*
 * HOOK (0 - 6.3s)
 *
 * Satu gagasan visual saja: KEKACAUAN JADI KETERATURAN.
 *
 * 75 angka berhamburan acak di layar - itulah bingo seperti yang orang kenal,
 * bola diaduk, tidak ada yang bisa kamu perbuat. Lalu semuanya membeku, dan
 * angka-angka itu ditarik ke sembilan posisi grid logo TheBingoFi.
 *
 * Transisi ini dipilih karena logo kita KEBETULAN grid 3x3 - jadi "angka acak
 * mengendap jadi struktur" bukan metafora yang ditempel, ia memang bentuk
 * mereknya. Penonton belum diberi tahu apa pun tentang produknya, tapi sudah
 * menerima klaim intinya: yang tadinya untung-untungan, sekarang punya bentuk.
 */

const COUNT = 75;
const FREEZE = 74; // frame saat kekacauan berhenti
const PULL_END = 138; // frame saat semua angka sudah di posisi logo

interface Speck {
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly drift: number;
  readonly cell: number;
  readonly seed: number;
}

/** Sembilan titik grid logo, dalam koordinat layar, tempat angka mengendap. */
const logoSlots = (): readonly { x: number; y: number }[] => {
  const size = 300;
  const gap = size * 0.055;
  const cell = (size - gap * 2) / 3;
  const originX = WIDTH / 2 - size / 2 + cell / 2;
  const originY = HEIGHT / 2 - size / 2 + cell / 2;
  return LOGO_ON.map((_, i) => ({
    x: originX + (i % 3) * (cell + gap),
    y: originY + Math.floor(i / 3) * (cell + gap),
  }));
};

const SLOTS = logoSlots();

const SPECKS: readonly Speck[] = Array.from({ length: COUNT }, (_, i): Speck => {
  /*
   * `random()` Remotion itu deterministik per-seed - wajib di sini, karena
   * Math.random() akan menghasilkan tata letak berbeda di tiap frame yang
   * dirender (dan render terdistribusi bikin frame-nya tidak nyambung).
   */
  const cellPool = LOGO_ON.flatMap((on, idx) => (on ? [idx] : []));
  return {
    n: 1 + Math.floor(random(`n${i}`) * 25),
    x: random(`x${i}`) * WIDTH,
    y: random(`y${i}`) * HEIGHT,
    size: 26 + random(`s${i}`) * 54,
    drift: (random(`d${i}`) - 0.5) * 260,
    cell: cellPool[Math.floor(random(`c${i}`) * cellPool.length)] ?? 4,
    seed: random(`p${i}`),
  };
});

export const Hook: React.FC = () => {
  const frame = useCurrentFrame();

  /* Angka ditarik ke logo, lalu logo aslinya mengambil alih. */
  const pull = interpolate(frame, [FREEZE, PULL_END], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const logoIn = interpolate(frame, [PULL_END - 26, PULL_END + 6], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  /* Hook memudar ke scene judul, bukan cut: kamera sudah bergerak di baliknya. */
  const out = interpolate(frame, [S.hook.to - 26, S.hook.to], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ position: "absolute", inset: 0, background: C.night, opacity: out }}>
      {SPECKS.map((p, i) => {
        const slot = SLOTS[p.cell] ?? { x: WIDTH / 2, y: HEIGHT / 2 };

        /*
         * Waktu kekacauan BERHENTI di FREEZE. Ini yang bikin "membeku" kebaca:
         * kalau angka masih melayang sambil ditarik, penonton cuma melihat
         * satu gerakan berkelanjutan, bukan dua babak - kacau, lalu tertata.
         */
        const t = Math.min(frame, FREEZE);
        const chaosX = p.x + Math.sin(t / 24 + p.seed * 9) * p.drift * 0.25;
        const chaosY = ((p.y + t * (0.6 + p.seed * 1.4)) % (HEIGHT + 160)) - 80;

        const x = interpolate(pull, [0, 1], [chaosX, slot.x]);
        const y = interpolate(pull, [0, 1], [chaosY, slot.y]);
        const scale = interpolate(pull, [0, 1], [1, 0.15]);

        /* Kedip acak selama fase kacau; padam total setelah mengendap. */
        const flicker = 0.25 + Math.abs(Math.sin(t / 9 + p.seed * 20)) * 0.55;
        const opacity = interpolate(pull, [0, 0.75, 1], [flicker, 0.5, 0]);

        return (
          <span
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              transform: `translate(-50%, -50%) scale(${scale})`,
              fontFamily: FONT.display,
              fontWeight: 800,
              fontSize: p.size,
              color: p.seed > 0.72 ? C.glacier : alpha(C.ice, 0.85),
              opacity,
            }}
          >
            {p.n}
          </span>
        );
      })}

      {/*
        Kilat tumbukan + garis kecepatan tepat di detik kekacauan berhenti.
        Tanpa ini, "membeku" cuma perubahan kecepatan - sesuatu yang mudah
        terlewat. Dengan tumbukan, penonton merasakan ADA YANG MENGHENTIKANNYA,
        dan itu bacaan yang benar: seseorang mengambil alih undian.
      */}
      <SpeedLines
        progress={interpolate(frame, [FREEZE, FREEZE + 26], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: C.frost,
          opacity: interpolate(frame, [FREEZE - 2, FREEZE, FREEZE + 9], [0, 0.5, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      />

      {/* Logo asli mengambil alih tepat saat angka-angka padam di posisinya. */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: `translate(-50%, -50%) scale(${interpolate(logoIn, [0, 1], [0.86, 1])})`,
          opacity: logoIn,
        }}
      >
        <LogoMark size={300} glow={logoIn} />
      </div>

      <Line text="Bingo is luck." from={16} to={FREEZE + 4} />
      <Line text="We turned it into a decision." from={FREEZE + 8} to={PULL_END - 20} accent />
    </div>
  );
};

/** Satu baris kalimat pembuka, di bawah tengah layar. */
const Line: React.FC<{
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly accent?: boolean;
}> = ({ text, from, to, accent = false }) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [from, from + 12, to - 8, to], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (t <= 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 210,
        textAlign: "center",
        opacity: t,
        transform: `translateY(${interpolate(t, [0, 1], [18, 0])}px)`,
        fontFamily: FONT.display,
        fontWeight: 800,
        fontSize: 78,
        letterSpacing: -1,
        color: accent ? C.frost : alpha(C.ice, 0.75),
        /* Bayangan tinta padat yang meleset, bukan glow lembut: huruf jadi
           terbaca seperti lettering komik yang dicetak di atas panel. */
        textShadow: `5px 5px 0 ${C.ink}, 0 12px 60px ${C.night}`,
      }}
    >
      {text}
    </div>
  );
};
