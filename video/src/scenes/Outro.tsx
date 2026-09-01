import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { ComicSurface } from "../components/Comic";
import { LogoMark, Wordmark } from "../components/Logo";
import { Reveal } from "../components/Type";
import { C, FONT, alpha } from "../theme";
import { S } from "../timeline";

/*
 * PENUTUP (56.7 - 63.0s)
 *
 * Satu ajakan, satu alamat. Tidak ada daftar fitur lagi di sini: apa pun yang
 * belum tersampaikan dalam 57 detik pertama tidak akan tertolong oleh bullet
 * di kartu penutup.
 *
 * Yang wajib ada justru baris terakhirnya - free to play, tanpa taruhan. Video
 * ini akan ditonton orang yang mengira "bingo + crypto" berarti judi, dan
 * kalimat itu satu-satunya yang memutus asumsi tersebut sebelum mereka pergi.
 */
export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  /*
   * Kaca beku di atas dunia. Sekadar lapisan gelap 90% tidak cukup: stasiun
   * judul persis di belakang kartu ini, jadi wordmark-nya menembus samar dan
   * hasilnya terbaca sebagai gambar dobel, bukan kedalaman. Blur-nya yang
   * mengubahnya jadi latar - dan kebetulan pas dengan tema salju.
   */
  const veil = interpolate(frame, [0, 34], [0, 0.86], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const blur = interpolate(frame, [0, 34], [0, 18], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  /* Fade to black di ujung, jangan cut mendadak. */
  const fade = interpolate(frame, [S.outro.duration - 22, S.outro.duration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: alpha(C.night, veil),
          backdropFilter: `blur(${blur}px)`,
        }}
      />

      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 34,
        }}
      >
        <Reveal delay={20}>
          <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
            <LogoMark size={116} />
            <Wordmark size={96} />
          </div>
        </Reveal>

        <Reveal delay={34}>
          <div
            style={{
              fontFamily: FONT.display,
              fontSize: 52,
              fontWeight: 700,
              color: C.frost,
              textAlign: "center",
            }}
          >
            Play free. Own your edge.
          </div>
        </Reveal>

        <Reveal delay={48} style={{ marginTop: 10 }}>
          <ComicSurface fill={C.frost} cut={16} border={4} shadow={11}>
            <div
              style={{
                padding: "18px 46px",
                color: C.ink,
                fontFamily: FONT.mono,
                fontSize: 36,
                fontWeight: 600,
                letterSpacing: 0.5,
              }}
            >
              thebingofi.vercel.app
            </div>
          </ComicSurface>
        </Reveal>

        <Reveal delay={62} style={{ marginTop: 8 }}>
          <div
            style={{
              fontFamily: FONT.body,
              fontSize: 26,
              fontWeight: 600,
              letterSpacing: 2,
              textTransform: "uppercase",
              color: alpha(C.ice, 0.6),
            }}
          >
            Built on GIWA. Free to play, no betting, no token.
          </div>
        </Reveal>
      </div>

      <div style={{ position: "absolute", inset: 0, background: "#000", opacity: fade }} />
    </div>
  );
};
