import { ImageResponse } from "next/og";

import { cellsOf, parseChallenge } from "@/lib/dailyChallenge";

const GOLD = "#f3cd73";
const GOLD_DEEP = "#c6a054";
const NIGHT = "#0b1020";
const CARD = "#141b33";

/**
 * The preview image a "beat my Daily" link unfurls with (app/daily/page.tsx
 * points its og:image here): the challenger's marked cells - positions only,
 * no numbers, so it spoils nothing - their calls and score, and the dare.
 */
export function GET(request: Request) {
  const challenge = parseChallenge(new URL(request.url).searchParams);
  const cells = challenge ? cellsOf(challenge.mask) : Array.from({ length: 25 }, () => false);
  const rows = [0, 1, 2, 3, 4].map((row) => cells.slice(row * 5, row * 5 + 5));

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        gap: 72,
        padding: "0 90px",
        background: `radial-gradient(circle at 30% 40%, #1d2850 0%, ${NIGHT} 70%)`,
        color: "#f5ecd7",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 28,
          borderRadius: 32,
          background: CARD,
          border: `3px solid ${GOLD_DEEP}`,
        }}
      >
        {rows.map((row, r) => (
          <div key={r} style={{ display: "flex", gap: 12 }}>
            {row.map((on, c) => (
              <div
                key={c}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 12,
                  background: on ? GOLD : NIGHT,
                  boxShadow: on ? `0 0 18px ${GOLD_DEEP}` : "none",
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18, flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 8, color: GOLD_DEEP, fontWeight: 700 }}>
          THEBINGOFI
        </div>
        <div style={{ display: "flex", fontSize: 64, fontWeight: 800, color: GOLD }}>
          {challenge ? `Daily #${challenge.number}` : "Daily Challenge"}
        </div>
        {/* The name gets its own line, at most two, so a long one can't push past the frame. */}
        {challenge && (
          <div
            style={{
              display: "block",
              fontSize: 44,
              fontWeight: 800,
              lineHeight: 1.2,
              lineClamp: 2,
              wordBreak: "break-word",
            }}
          >
            {challenge.nickname}
          </div>
        )}
        <div style={{ display: "flex", fontSize: 36, lineHeight: 1.25 }}>
          {challenge
            ? `got BINGO in ${challenge.calls} calls · ${challenge.score} pts`
            : "Same numbers for everyone. One shot a day."}
        </div>
        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            marginTop: 12,
            padding: "14px 30px",
            borderRadius: 999,
            background: GOLD,
            color: NIGHT,
            fontSize: 36,
            fontWeight: 800,
          }}
        >
          Can you beat it?
        </div>
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}
