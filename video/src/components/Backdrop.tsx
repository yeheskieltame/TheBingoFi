import React from "react";
import { Img, staticFile } from "remotion";

import { AT, WORLD } from "../timeline";
import { C, alpha } from "../theme";

/**
 * Latar dunia. Bukan sekadar hiasan: tanpa tekstur, panning melintasi ruang
 * gelap kosong terlihat DIAM - tidak ada apa pun yang bergerak melewati frame,
 * jadi mata tidak punya bukti kamera sedang bergerak. Grid halus ini yang
 * memberi parallax, dan itu satu-satunya alasan gerakan kamera kebaca.
 */
export const Backdrop: React.FC = () => (
  <div style={{ position: "absolute", inset: 0, background: C.night }}>
    {/* Art latar frontend, dipakai di stasiun judul supaya video dan aplikasi
        terasa satu produk sejak frame pertama. */}
    <Img
      src={staticFile("bg.webp")}
      style={{
        position: "absolute",
        left: AT.title.x - 2200,
        top: AT.title.y - 900,
        width: 4400,
        opacity: 0.5,
        maskImage: "radial-gradient(ellipse at center, black 25%, transparent 72%)",
      }}
    />

    {/* Grid halus + grid besar: dua frekuensi supaya parallax tetap kebaca
        baik saat kamera rapat (grid kecil) maupun saat mundur jauh (grid besar). */}
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundImage: [
          `linear-gradient(${alpha(C.ice, 0.035)} 1.5px, transparent 1.5px)`,
          `linear-gradient(90deg, ${alpha(C.ice, 0.035)} 1.5px, transparent 1.5px)`,
          `linear-gradient(${alpha(C.glacier, 0.09)} 3px, transparent 3px)`,
          `linear-gradient(90deg, ${alpha(C.glacier, 0.09)} 3px, transparent 3px)`,
        ].join(","),
        backgroundSize: "130px 130px, 130px 130px, 650px 650px, 650px 650px",
      }}
    />

    {/* Cahaya di tiap stasiun: menandai "ada sesuatu di sana" bahkan saat masih
        jauh, jadi perpindahan kamera terasa menuju tujuan, bukan mengembara. */}
    {Object.values(AT).map((p, i) => (
      <div
        key={i}
        style={{
          position: "absolute",
          left: p.x - 1250,
          top: p.y - 1250,
          width: 2500,
          height: 2500,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${alpha(C.glacier, 0.16)} 0%, transparent 62%)`,
        }}
      />
    ))}

    {/* Garis penghubung antar stasiun. Baru benar-benar terbaca di shot mundur
        di akhir, dan di situlah ia bekerja: film ternyata satu peta. */}
    <svg
      width={WORLD.w}
      height={WORLD.h}
      style={{ position: "absolute", inset: 0 }}
      fill="none"
      stroke={alpha(C.glacier, 0.4)}
      strokeWidth={4}
      strokeDasharray="18 22"
    >
      <path
        d={`M ${AT.title.x} ${AT.title.y + 360} C ${AT.title.x} ${AT.turn.y}, ${AT.turn.x} ${AT.title.y}, ${AT.turn.x} ${AT.turn.y - 400}`}
      />
      <path d={`M ${AT.turn.x + 800} ${AT.turn.y} L ${AT.skills.x - 1150} ${AT.skills.y}`} />
      <path d={`M ${AT.skills.x + 1150} ${AT.skills.y} L ${AT.chain.x - 1000} ${AT.chain.y}`} />
      <path
        d={`M ${AT.chain.x} ${AT.chain.y + 420} C ${AT.chain.x} ${AT.social.y}, ${AT.social.x} ${AT.chain.y}, ${AT.social.x} ${AT.social.y - 400}`}
      />
    </svg>
  </div>
);
