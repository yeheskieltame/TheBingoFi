import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { ComicPanel } from "../components/Comic";
import { LogoMark } from "../components/Logo";
import { C, FONT, alpha } from "../theme";
import { DURATION, S } from "../timeline";

/*
 * Screen layer (not world layer): brand, captions, and the progress bar.
 *
 * Deliberately does NOT follow the camera. Explanatory copy placed in the
 * world would get cropped every time the camera pushes in - and that
 * always happens at exactly the most important moment, because that's when
 * the camera pushes in. In the screen layer, the copy always stays whole
 * and legible no matter the zoom.
 */

/**
 * Per-chapter captions. One sentence, one idea.
 *
 * All of them are kept to fit on ONE LINE. Not a matter of taste: a
 * two-line box grows upward and starts covering content below at each
 * station (skill card names, feature chips), and the viewer loses exactly
 * the part being narrated.
 */
const CAPTIONS: readonly { from: number; to: number; text: string }[] = [
  { from: S.turn.from + 20, to: S.turn.to - 10, text: "Players call the numbers in turns. No server RNG." },
  { from: S.skills.from + 20, to: S.skills.to - 10, text: "Skills are NFT cards you equip before the match." },
  { from: S.chain.from + 20, to: S.chain.to - 10, text: "The chain holds ownership, never your turn." },
  { from: S.social.from + 20, to: S.social.to - 10, text: "Rewards are XP and cosmetics. Never money." },
];

export const Hud: React.FC = () => {
  const frame = useCurrentFrame();
  /* The HUD steps aside during the hook and the closing: two moments that need to fill the screen. */
  const on = interpolate(frame, [S.hook.to - 20, S.hook.to + 10, S.reveal.to - 30, S.reveal.to], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (on <= 0) return null;

  return (
    <div style={{ position: "absolute", inset: 0, opacity: on, pointerEvents: "none" }}>
      {/* The brand sits in the TOP RIGHT. The top left is already used by each
          station's title in the world, and the two would collide every time
          the camera stops right in the center of a station. */}
      <div style={{ position: "absolute", right: 64, top: 56, display: "flex", alignItems: "center", gap: 16 }}>
        <LogoMark size={40} glow={0} />
        <span style={{ fontFamily: FONT.display, fontSize: 30, fontWeight: 800, color: alpha(C.frost, 0.9) }}>
          TheBingoFi
        </span>
      </div>

      {CAPTIONS.map((c) => (
        <Caption key={c.from} {...c} />
      ))}

      {/* A thin progress bar: tells the viewer this video is short, which
          raises the odds they stick around for the call to action at the end. */}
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
        A solid panel with an ink border, not frosted glass. `backdrop-filter:
        blur` is glassmorphism - a web-interface tell, and exactly what made
        the earlier version look like a template. A solid fill is also easier
        to read over a busy board or artwork.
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
