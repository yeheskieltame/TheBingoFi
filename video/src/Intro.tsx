import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile } from "remotion";

import { Camera, Station } from "./camera/Camera";
import { Backdrop } from "./components/Backdrop";
import { ChainScene } from "./scenes/ChainScene";
import { Hook } from "./scenes/Hook";
import { Hud } from "./scenes/Hud";
import { Outro } from "./scenes/Outro";
import { SkillsScene } from "./scenes/SkillsScene";
import { SocialScene } from "./scenes/SocialScene";
import { TitleScene } from "./scenes/TitleScene";
import { TurnScene } from "./scenes/TurnScene";
import { C, alpha } from "./theme";
import { AT, DURATION, S } from "./timeline";

/**
 * Sebuah scene di dunia: mulai di frame `from`, lalu TETAP TERPASANG sampai
 * film habis.
 *
 * Ini bukan kelalaian. Scene yang di-unmount setelah babaknya lewat akan
 * membuat shot mundur di akhir memperlihatkan peta kosong - padahal seluruh
 * gunanya shot itu adalah memperlihatkan semua yang tadi dilewati masih ada
 * di tempatnya. Animasi "masuk" tiap scene tetap jalan sekali di awal, karena
 * Sequence memberi frame lokal yang dimulai dari nol.
 */
const WorldScene: React.FC<{
  readonly from: number;
  readonly at: { x: number; y: number };
  readonly name: string;
  readonly children: React.ReactNode;
}> = ({ from, at, name, children }) => (
  <Sequence from={from} durationInFrames={DURATION - from} layout="none" name={name}>
    <Station at={at}>{children}</Station>
  </Sequence>
);

export const Intro: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.night }}>
    {/*
      Musik latar. Traknya 65 detik, filmnya 63, jadi selalu ada sisa - yang
      dipakai untuk memudarkannya, bukan memotongnya. Musik yang terpotong di
      tengah nada adalah hal paling murah yang bisa merusak kesan akhir video
      yang selebihnya rapi.
    */}
    <Audio
      src={staticFile("soundtrack.m4a")}
      volume={(f) =>
        interpolate(
          f,
          [0, 20, DURATION - 60, DURATION - 6],
          // Turun ke 0.42 di bagian akhir supaya kartu penutup terasa mereda,
          // lalu benar-benar nol tepat sebelum frame terakhir.
          [0, 0.62, 0.42, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
        )
      }
    />

    <Camera>
      <Backdrop />
      <WorldScene from={S.title.from} at={AT.title} name="Title">
        <TitleScene />
      </WorldScene>
      <WorldScene from={S.turn.from} at={AT.turn} name="Turn">
        <TurnScene />
      </WorldScene>
      <WorldScene from={S.skills.from} at={AT.skills} name="Skills">
        <SkillsScene />
      </WorldScene>
      <WorldScene from={S.chain.from} at={AT.chain} name="Chain">
        <ChainScene />
      </WorldScene>
      <WorldScene from={S.social.from} at={AT.social} name="Social">
        <SocialScene />
      </WorldScene>
    </Camera>

    {/* Hook dan outro hidup di ruang LAYAR, bukan ruang dunia: keduanya harus
        penuh frame tanpa peduli di mana kamera sedang berada. */}
    <Sequence durationInFrames={S.hook.duration} layout="none" name="Hook">
      <Hook />
    </Sequence>

    <Hud />

    <Sequence from={S.outro.from} layout="none" name="Outro">
      <Outro />
    </Sequence>

    {/* Vignette menutup segalanya: menarik mata ke tengah dan menyembunyikan
        tepi dunia saat kamera mundur jauh. */}
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        background: `radial-gradient(ellipse at center, transparent 52%, ${alpha(C.night, 0.75)} 100%)`,
      }}
    />
  </AbsoluteFill>
);
