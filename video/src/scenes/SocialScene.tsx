import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";

import { Chip, Kicker, Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * SOSIAL (43.7 - 53.0s)
 *
 * Ini bagian yang paling menentukan untuk track Consumer/Social, jadi ia tidak
 * boleh terlihat seperti daftar fitur tempelan. Yang ditunjukkan screenshot
 * PRODUK SUNGGUHAN dari `docs/images/` - halaman yang sama yang bisa dibuka
 * penonton hari ini, bukan mockup. Satu-satunya bukti retensi yang meyakinkan
 * adalah bahwa barangnya sudah jalan.
 */

const SHOTS = [
  { file: "daily", label: "Daily Challenge", note: "One deterministic puzzle a day, same for everyone" },
  { file: "plaza", label: "Plaza", note: "Post results, boards and NFTs to a shared feed" },
  { file: "market", label: "Marketplace", note: "Dynamic pricing, scarcity tiers, EIP-2981 royalties" },
] as const;

/* Lebar dipilih supaya BARIS UTUH muat di frame saat kamera berhenti di sini
   (lihat camera/path.ts). Kalau dilebarkan, screenshot pertama terpotong tepi
   kiri justru di shot yang seharusnya membuktikan produknya sudah jalan. */
const SHOT_W = 580;
const GAP = 60;
const ROW_LEFT = 960 - (SHOTS.length * SHOT_W + (SHOTS.length - 1) * GAP) / 2;

export const SocialScene: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", left: 78, top: 74 }}>
        <Reveal>
          <Kicker>04 / Retention</Kicker>
        </Reveal>
        <Reveal delay={8} style={{ marginTop: 18 }}>
          <Title size={78}>A reason to come back tomorrow</Title>
        </Reveal>
      </div>

      {/* Chip fitur ditaruh DI ATAS screenshot, bukan di bawah. Di bawah, ia
          bertabrakan dengan kotak narasi di sudut kiri-bawah layar. */}
      <Reveal
        delay={96}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 236,
          display: "flex",
          justifyContent: "center",
          gap: 16,
        }}
      >
        <Chip>Quests</Chip>
        <Chip>Streaks</Chip>
        <Chip>Referrals</Chip>
        <Chip>Clubs</Chip>
        <Chip>Leaderboards</Chip>
        <Chip tone={C.glacier}>Season pass, cosmetics only</Chip>
      </Reveal>

      <div style={{ position: "absolute", left: ROW_LEFT, top: 330, display: "flex", gap: GAP }}>
        {SHOTS.map((shot, i) => {
          const t = interpolate(frame, [34 + i * 14, 60 + i * 14], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          /* Kemiringan kecil dan berselang-seling: tiga persegi panjang sejajar
             terbaca sebagai slide, sedikit miring terbaca sebagai tumpukan.
             Hanya GAMBARNYA yang dimiringkan - memiringkan seluruh kartu ikut
             memiringkan labelnya, dan teks miring terbaca sebagai salah pasang. */
          const tilt = (i - 1) * 2.2;

          return (
            <div
              key={shot.file}
              style={{
                width: SHOT_W,
                opacity: t,
                transform: `translateY(${interpolate(t, [0, 1], [60, 0])}px)`,
              }}
            >
              <div
                style={{
                  borderRadius: 20,
                  overflow: "hidden",
                  transform: `rotate(${tilt}deg)`,
                  border: `2px solid ${alpha(C.frost, 0.16)}`,
                  boxShadow: `0 40px 90px ${alpha(C.night, 0.9)}`,
                }}
              >
                <Img src={staticFile(`shots/${shot.file}.png`)} style={{ width: SHOT_W, display: "block" }} />
              </div>
              <div style={{ marginTop: 22, fontFamily: FONT.display, fontSize: 36, fontWeight: 800, color: C.frost }}>
                {shot.label}
              </div>
              <div
                style={{
                  marginTop: 6,
                  fontFamily: FONT.body,
                  fontSize: 22,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  color: alpha(C.ice, 0.72),
                }}
              >
                {shot.note}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
