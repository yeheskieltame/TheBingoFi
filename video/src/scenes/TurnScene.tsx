import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { BOARD_SIZE, Board, BingoLetters, DEMO_BOARD, cellCenter } from "../components/Board";
import { Cursor } from "../components/Cursor";
import { ChapterTag } from "../components/Comic";
import { Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * GILIRAN (11.3 - 22.3s)
 *
 * Bagian terpenting di seluruh video. Kalau penonton cuma ingat satu hal,
 * harus yang ini: DI SINI PEMAIN YANG MEMANGGIL ANGKA. Bukan server, bukan
 * mesin acak. Itu satu-satunya perubahan aturan yang mengubah bingo dari
 * undian jadi permainan, dan semua sisanya (skill, ranked, NFT) berdiri di
 * atasnya.
 *
 * Makanya klik itu dipentaskan: kursor terlihat memilih, kamera menekan masuk
 * tepat saat tombol turun, sel memantul, lalu satu garis selesai dan huruf B
 * menyala. Sebab-akibatnya harus mustahil disalahpahami.
 */

/** Board dipasang di tengah stasiun secara horizontal. */
const BOARD_LEFT = 960 - BOARD_SIZE / 2;
const BOARD_TOP = 400;

/** Sel yang diklik pemain: nilai 7, tepat di tengah, melengkapi baris ketiga. */
const PICK = 12;
/** Sel yang ter-mark karena panggilan LAWAN, membuktikan panggilan kena semua board. */
const OPPONENT_PICK = 2;

/*
 * Waktu di sini terkunci ke jalur kamera (camera/path.ts), bukan berdiri
 * sendiri: klik jatuh tepat saat kamera selesai menekan masuk (lokal 175),
 * dan panggilan lawan menunggu sampai kamera mundur lagi (lokal 285) supaya
 * panel pemain di kanan tidak terpotong justru di beat yang menjelaskannya.
 */
const CLICK = 178;
const OPPONENT_CALL = 296;

/**
 * Sel yang sudah ter-mark sebelum klik. Sengaja disusun agar baris ketiga
 * (index 10..14) tinggal kurang SATU sel - yaitu sel yang diklik - supaya
 * satu klik langsung menyelesaikan satu garis dan huruf B menyala.
 */
const PRE_MARKED = [0, 6, 10, 11, 13, 14, 18, 21, 24];

const markedAt = new Map<number, number>([
  ...PRE_MARKED.map((i, n): [number, number] => [i, 46 + n * 3]),
  [PICK, CLICK + 2],
  [OPPONENT_PICK, OPPONENT_CALL],
]);

const pickCenter = cellCenter(PICK);

export const TurnScene: React.FC = () => {
  const frame = useCurrentFrame();
  const marked = frame >= CLICK + 2;

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", left: 78, top: 74 }}>
        <Reveal>
          <ChapterTag>01 / The turn</ChapterTag>
        </Reveal>
        <Reveal delay={8} style={{ marginTop: 18 }}>
          <Title size={78}>You call the numbers</Title>
        </Reveal>
      </div>

      {/* Deret B-I-N-G-O: satu huruf per garis selesai, sama seperti di match. */}
      <Reveal
        delay={22}
        style={{ position: "absolute", left: 0, right: 0, top: 244, display: "flex", justifyContent: "center" }}
      >
        <BingoLetters litAt={[CLICK + 14]} size={76} />
      </Reveal>

      {/* Pil status, meniru banner giliran di web. */}
      <StatusPill />

      <Reveal delay={34} style={{ position: "absolute", left: BOARD_LEFT, top: BOARD_TOP }}>
        <Board numbers={DEMO_BOARD} markedAt={markedAt} hovered={marked ? null : PICK} />

        {/* Angka yang baru dipanggil melayang keluar dari sel yang diklik.
            Ini penghubung sebab-akibatnya: sel ini -> panggilan ini. */}
        <CalledChip value={7} at={CLICK + 4} x={pickCenter.x} y={pickCenter.y} />
      </Reveal>

      {/* Kursor sempat mampir ke sel lain sebelum memilih. Ragu sesaat itu yang
          menjual "ini keputusan": kursor yang meluncur lurus ke satu sel
          terlihat seperti animasi yang sudah ditentukan, bukan pilihan. */}
      <Cursor
        stops={[
          { f: 110, x: BOARD_LEFT + BOARD_SIZE + 150, y: BOARD_TOP + BOARD_SIZE - 40 },
          { f: 146, x: BOARD_LEFT + cellCenter(23).x, y: BOARD_TOP + cellCenter(23).y },
          { f: CLICK - 2, x: BOARD_LEFT + pickCenter.x, y: BOARD_TOP + pickCenter.y },
          { f: CLICK + 48, x: BOARD_LEFT + pickCenter.x, y: BOARD_TOP + pickCenter.y },
          { f: CLICK + 98, x: BOARD_LEFT + BOARD_SIZE + 220, y: BOARD_TOP + BOARD_SIZE + 60 },
        ]}
        clickAt={[CLICK]}
        hideAfter={CLICK + 102}
      />

      {/* Baris lawan. Muncul belakangan supaya tidak menarik mata saat klik. */}
      <OpponentRow />
    </div>
  );
};

/** Pil status di atas board: giliranmu -> lawan memanggil. */
const StatusPill: React.FC = () => {
  const frame = useCurrentFrame();
  const yours = frame < CLICK + 20;
  const t = interpolate(frame, [30, 44], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 344,
        display: "flex",
        justifyContent: "center",
        opacity: t,
      }}
    >
      <span
        style={{
          padding: "10px 30px",
          borderRadius: 999,
          fontFamily: FONT.display,
          fontSize: 26,
          fontWeight: 800,
          color: yours ? C.glacierInk : C.frost,
          background: yours ? C.frost : alpha(C.frost, 0.1),
          border: `1.5px solid ${yours ? C.frost : alpha(C.frost, 0.2)}`,
        }}
      >
        {yours ? "Your turn, pick a number" : "Bot Lv7 is calling"}
      </span>
    </div>
  );
};

/** Angka yang dipanggil, melayang naik dari sel yang diklik lalu memudar. */
const CalledChip: React.FC<{
  readonly value: number;
  readonly at: number;
  readonly x: number;
  readonly y: number;
}> = ({ value, at, x, y }) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [at, at + 46], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (frame < at || t >= 1) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        transform: `translate(-50%, -50%) translateY(${interpolate(t, [0, 1], [0, -130])}px) scale(${interpolate(t, [0, 0.25, 1], [0.6, 1.15, 1])})`,
        opacity: interpolate(t, [0, 0.2, 0.75, 1], [0, 1, 1, 0]),
        padding: "8px 22px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        fontFamily: FONT.display,
        fontSize: 30,
        fontWeight: 800,
        color: C.glacierInk,
        background: C.frost,
        boxShadow: `0 16px 40px ${alpha(C.frost, 0.3)}`,
      }}
    >
      called {value}
    </div>
  );
};

/**
 * Dua baris pemain di bawah board. Fungsinya satu: memperlihatkan bahwa
 * panggilan itu KENA SEMUA ORANG - lawan ikut maju dari panggilan yang sama.
 */
const OpponentRow: React.FC = () => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [OPPONENT_CALL - 30, OPPONENT_CALL - 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (t <= 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        right: 96,
        top: 470,
        width: 400,
        opacity: t,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div
        style={{
          fontFamily: FONT.display,
          fontSize: 20,
          fontWeight: 700,
          letterSpacing: 3,
          textTransform: "uppercase",
          color: alpha(C.ice, 0.5),
        }}
      >
        Every call marks every board
      </div>
      {[
        { name: "You", lines: 1 },
        { name: "Bot Lv7", lines: 0 },
      ].map((p) => (
        <div
          key={p.name}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 22px",
            borderRadius: 16,
            background: alpha(C.frost, 0.06),
            border: `1.5px solid ${alpha(C.frost, 0.1)}`,
            fontFamily: FONT.display,
            fontSize: 26,
            fontWeight: 700,
            color: C.frost,
          }}
        >
          <span>{p.name}</span>
          <BingoLetters litAt={p.lines > 0 ? [CLICK + 14] : []} size={30} />
        </div>
      ))}
    </div>
  );
};
