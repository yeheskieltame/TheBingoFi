import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { CARD_W, SKILLS, SkillCard } from "../components/SkillCard";
import { Kicker, Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * SKILL (22.3 - 33.7s)
 *
 * Kamera MENGGESER melewati kartu, bukan memunculkan kartu satu per satu di
 * tempat. Bedanya penting: kalau kartu muncul-hilang di posisi yang sama,
 * penonton menerimanya sebagai daftar. Kalau ia harus didatangi, ia terbaca
 * sebagai koleksi - ada lima, letaknya berjauhan, dan yang terakhir jauh di
 * ujung. Itu persis kesan yang dibutuhkan untuk barang yang dijual.
 */

const GAP = 90;
const ROW_W = SKILLS.length * CARD_W + (SKILLS.length - 1) * GAP;
/** Baris kartu memang lebih lebar dari satu layar - itulah alasan kamera menggeser. */
const ROW_LEFT = 960 - ROW_W / 2;

export const SkillsScene: React.FC = () => {
  const frame = useCurrentFrame();

  /*
   * Judul ikut memudar begitu kamera mulai menggeser melewatinya. Tanpa ini,
   * kamera meninggalkannya di tengah jalan dan penonton melihat separuh
   * headline menggantung di tepi kiri frame - kelihatan seperti bug, bukan
   * gerakan kamera.
   */
  const titleOut = interpolate(frame, [190, 226], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
  <div style={{ position: "absolute", inset: 0 }}>
    <div style={{ position: "absolute", left: ROW_LEFT + 40, top: 96, width: 1000, opacity: titleOut }}>
      <Reveal>
        <Kicker>02 / Skills</Kicker>
      </Reveal>
      <Reveal delay={8} style={{ marginTop: 18 }}>
        <Title size={78}>Your edge is an asset</Title>
      </Reveal>
      <Reveal delay={16} style={{ marginTop: 16 }}>
        <div style={{ fontFamily: FONT.body, fontSize: 28, fontWeight: 600, color: alpha(C.ice, 0.8) }}>
          Two per loadout. One charge per match. Owned as ERC-1155 on GIWA.
        </div>
      </Reveal>
    </div>

    <div style={{ position: "absolute", left: ROW_LEFT, top: 350, display: "flex", gap: GAP }}>
      {SKILLS.map((skill, i) => (
        <SkillCard key={skill.id} skill={skill} delay={40 + i * 16} />
      ))}
    </div>

    {/* Anotasi di ujung kanan baris, tepat di tempat kamera menekan masuk ke
        Nullify. Counterplay adalah alasan skill di sini tidak jadi pay-to-win,
        jadi ia tidak boleh cuma jadi kartu kelima di daftar. */}
    <div
      style={{
        position: "absolute",
        left: ROW_LEFT + ROW_W + 150,
        top: 420,
        width: 400,
      }}
    >
      <Reveal delay={244}>
        <div
          style={{
            padding: "28px 32px",
            borderRadius: 24,
            background: alpha(C.amber, 0.1),
            border: `2px solid ${alpha(C.amber, 0.45)}`,
          }}
        >
          <div style={{ fontFamily: FONT.display, fontSize: 34, fontWeight: 800, color: C.amber }}>
            Every skill has a counter
          </div>
          <div
            style={{
              marginTop: 12,
              fontFamily: FONT.body,
              fontSize: 24,
              fontWeight: 600,
              lineHeight: 1.45,
              color: alpha(C.frost, 0.85),
            }}
          >
            Nullify cancels any skill as it resolves. Buying power never buys
            the win, it buys the read.
          </div>
        </div>
      </Reveal>
    </div>
  </div>
  );
};
