import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { ComicPanel } from "../components/Comic";
import { LogoMark } from "../components/Logo";
import { C, FONT, alpha } from "../theme";
import { DURATION, S } from "../timeline";

/*
 * Lapisan layar (bukan lapisan dunia): merek, narasi, dan bar progres.
 *
 * Sengaja TIDAK ikut kamera. Kalimat penjelas yang ditaruh di dunia akan
 * terpotong tiap kali kamera menekan masuk - dan itu selalu terjadi tepat di
 * momen paling penting, karena di situlah kamera menekan masuk. Di lapisan
 * layar, kalimatnya selalu utuh dan terbaca berapa pun zoom-nya.
 */

/**
 * Narasi per bab. Satu kalimat, satu gagasan.
 *
 * Semuanya dijaga muat SATU BARIS. Bukan soal selera: kotak dua baris tumbuh
 * ke atas dan mulai menutupi konten di bawah tiap stasiun (nama kartu skill,
 * chip fitur), dan penonton kehilangan justru bagian yang sedang dinarasikan.
 */
const CAPTIONS: readonly { from: number; to: number; text: string }[] = [
  { from: S.turn.from + 20, to: S.turn.to - 10, text: "Players call the numbers in turns. No server RNG." },
  { from: S.skills.from + 20, to: S.skills.to - 10, text: "Skills are NFT cards you equip before the match." },
  { from: S.chain.from + 20, to: S.chain.to - 10, text: "The chain holds ownership, never your turn." },
  { from: S.social.from + 20, to: S.social.to - 10, text: "Rewards are XP and cosmetics. Never money." },
];

export const Hud: React.FC = () => {
  const frame = useCurrentFrame();
  /* HUD menepi saat hook dan penutup: dua momen yang harus penuh layar. */
  const on = interpolate(
    frame,
    [S.hook.to - 20, S.hook.to + 10, S.reveal.to - 30, S.reveal.to],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  if (on <= 0) return null;

  return (
    <div style={{ position: "absolute", inset: 0, opacity: on, pointerEvents: "none" }}>
      {/* Merek duduk di KANAN atas. Kiri atas sudah dipakai judul tiap stasiun
          di dunia, dan keduanya bertabrakan tiap kali kamera berhenti tepat di
          tengah sebuah stasiun. */}
      <div style={{ position: "absolute", right: 64, top: 56, display: "flex", alignItems: "center", gap: 16 }}>
        <LogoMark size={40} glow={0} />
        <span style={{ fontFamily: FONT.display, fontSize: 30, fontWeight: 800, color: alpha(C.frost, 0.9) }}>
          TheBingoFi
        </span>
      </div>

      {CAPTIONS.map((c) => (
        <Caption key={c.from} {...c} />
      ))}

      {/* Bar progres tipis: memberi tahu penonton video ini pendek, dan itu
          menaikkan peluang mereka bertahan sampai ajakan di akhir. */}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 5, background: alpha(C.frost, 0.08) }}>
        <div
          style={{
            width: `${(frame / DURATION) * 100}%`,
            height: "100%",
            background: C.glacier,
          }}
        />
      </div>
    </div>
  );
};

const Caption: React.FC<{ readonly from: number; readonly to: number; readonly text: string }> = ({
  from,
  to,
  text,
}) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [from, from + 14, to - 14, to], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (t <= 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: 64,
        bottom: 72,
        opacity: t,
        transform: `translateY(${interpolate(t, [0, 1], [14, 0])}px)`,
      }}
    >
      {/*
        Panel padat bergaris tinta, bukan kaca buram. `backdrop-filter: blur`
        adalah glassmorphism - penanda antarmuka web, dan justru itu yang bikin
        versi sebelumnya terlihat seperti template. Isi padat juga lebih mudah
        dibaca di atas board dan artwork yang ramai.
      */}
      <ComicPanel accent={C.glacier} style={{ maxWidth: 1180 }}>
        <div
          style={{
            padding: "20px 30px",
            fontFamily: FONT.body,
            fontSize: 32,
            fontWeight: 800,
            lineHeight: 1.35,
            color: C.ink,
          }}
        >
          {text}
        </div>
      </ComicPanel>
    </div>
  );
};
