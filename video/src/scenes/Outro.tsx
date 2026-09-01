import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { ComicSurface } from "../components/Comic";
import { LogoMark, Wordmark } from "../components/Logo";
import { Reveal } from "../components/Type";
import { C, FONT, alpha } from "../theme";
import { S } from "../timeline";

/*
 * OUTRO (56.7 - 63.0s)
 *
 * One call to action, one address. No more feature lists here: whatever
 * hasn't landed in the first 57 seconds won't be saved by a bullet point
 * on the closing card.
 *
 * What's non-negotiable is the last line - free to play, no betting. This
 * video will be watched by people who assume "bingo + crypto" means
 * gambling, and that line is the only thing that breaks that assumption
 * before they leave.
 */
export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  /*
   * A frosted-glass veil over the world. A plain 90% dark overlay isn't
   * enough: the title station sits right behind this card, so its wordmark
   * would bleed through faintly and the result would read as a double
   * image, not depth. The blur is what turns it into a backdrop - and it
   * happens to fit the snow theme.
   */
  const veil = interpolate(frame, [0, 34], [0, 0.86], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const blur = interpolate(frame, [0, 34], [0, 18], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  /* Fade to black at the end, no abrupt cut. */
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
