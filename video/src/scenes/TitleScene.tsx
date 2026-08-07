import React from "react";

import { LogoMark, Wordmark } from "../components/Logo";
import { Chip, Reveal } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * JUDUL (6.3 - 11.3s)
 *
 * Kamera baru saja mundur keluar dari logo, jadi scene ini tidak perlu
 * memperkenalkan apa pun lagi secara visual - ia cuma memberi nama pada apa
 * yang sudah dilihat, lalu menyerahkan panggung ke gameplay.
 */
export const TitleScene: React.FC = () => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 30,
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 34 }}>
      <LogoMark size={128} />
      <Wordmark size={104} />
    </div>

    <Reveal delay={14}>
      <div
        style={{
          fontFamily: FONT.display,
          fontSize: 44,
          fontWeight: 700,
          color: alpha(C.ice, 0.9),
          letterSpacing: 0.5,
        }}
      >
        Web2 gameplay. Web3 ownership.
      </div>
    </Reveal>

    <Reveal delay={26} style={{ display: "flex", gap: 16, marginTop: 12 }}>
      <Chip>Free to play</Chip>
      <Chip>2 to 5 players</Chip>
      {/* Ditulis besar-besar sejak awal, bukan disembunyikan di FAQ: game ini
          bukan judi, dan itu satu-satunya klaim yang harus mustahil salah baca. */}
      <Chip tone={C.amber}>No betting, ever</Chip>
    </Reveal>
  </div>
);
