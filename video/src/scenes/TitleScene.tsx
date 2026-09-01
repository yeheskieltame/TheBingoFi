import React from "react";

import { Stamp } from "../components/Comic";
import { LogoMark, Wordmark } from "../components/Logo";
import { Reveal } from "../components/Type";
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

    {/* Sudut miring tiap stempel sengaja berbeda-beda. Tiga stempel dengan
        kemiringan identik kembali terbaca sebagai deretan tab; yang berbeda
        terbaca sebagai stiker yang ditempel satu per satu. */}
    <Reveal delay={26} style={{ display: "flex", alignItems: "center", gap: 26, marginTop: 22 }}>
      <Stamp tilt={-1.8} size={24}>
        Free to play
      </Stamp>
      <Stamp tone={C.ice} tilt={1} size={24}>
        2 to 5 players
      </Stamp>
      {/* Ditulis besar-besar sejak awal, bukan disembunyikan di FAQ: game ini
          bukan judi, dan itu satu-satunya klaim yang harus mustahil salah baca. */}
      <Stamp tone={C.amber} tilt={-1.2} size={24}>
        No betting, ever
      </Stamp>
    </Reveal>
  </div>
);
