import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";

import { ChapterTag, ComicFrame, Stamp } from "../components/Comic";
import { Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * SOCIAL (43.7 - 53.0s)
 *
 * This is the most decisive part for the Consumer/Social track, so it can't
 * look like a bolted-on feature list. What the screenshots show is the
 * ACTUAL PRODUCT from `docs/images/` - the same pages the viewer can open
 * today, not a mockup. The only convincing proof of retention is that the
 * thing already works.
 */

const SHOTS = [
  { file: "daily", label: "Daily Challenge", note: "One deterministic puzzle a day, same for everyone" },
  { file: "plaza", label: "Plaza", note: "Post results, boards and NFTs to a shared feed" },
  { file: "market", label: "Marketplace", note: "Dynamic pricing, scarcity tiers, EIP-2981 royalties" },
] as const;

/* The width is chosen so the WHOLE ROW fits in the frame when the camera
   stops here (see camera/path.ts). If widened, the first screenshot would
   get cropped at the left edge, in the very shot meant to prove the
   product already works. */
const SHOT_W = 580;
const GAP = 60;
const ROW_LEFT = 960 - (SHOTS.length * SHOT_W + (SHOTS.length - 1) * GAP) / 2;

export const SocialScene: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", left: 78, top: 74 }}>
        <Reveal>
          <ChapterTag>04 / Retention</ChapterTag>
        </Reveal>
        <Reveal delay={8} style={{ marginTop: 18 }}>
          <Title size={78}>A reason to come back tomorrow</Title>
        </Reveal>
      </div>

      {/* Feature chips are placed ABOVE the screenshots, not below. Below, they
          would collide with the narration box in the bottom-left corner of the screen. */}
      <Reveal
        delay={96}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 236,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 22,
        }}
      >
        {[
          { label: "Quests", tone: C.frost },
          { label: "Streaks", tone: C.frost },
          { label: "Referrals", tone: C.ice },
          { label: "Clubs", tone: C.ice },
          { label: "Leaderboards", tone: C.frost },
          { label: "Cosmetics only", tone: C.glacier },
        ].map((s, i) => (
          <Stamp key={s.label} tone={s.tone} size={18} tilt={i % 2 === 0 ? -1.4 : 1.2}>
            {s.label}
          </Stamp>
        ))}
      </Reveal>

      <div style={{ position: "absolute", left: ROW_LEFT, top: 330, display: "flex", gap: GAP }}>
        {SHOTS.map((shot, i) => {
          const t = interpolate(frame, [34 + i * 14, 60 + i * 14], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          /* A small alternating tilt: three aligned rectangles read as a slide
             deck, slightly tilted reads as a stack. Only the IMAGE is tilted -
             tilting the whole card would tilt its label too, and slanted text
             reads as a misalignment. */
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
              <ComicFrame style={{ transform: `rotate(${tilt}deg)` }}>
                <Img src={staticFile(`shots/${shot.file}.png`)} style={{ width: SHOT_W, display: "block" }} />
              </ComicFrame>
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
