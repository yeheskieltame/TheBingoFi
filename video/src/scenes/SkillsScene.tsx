import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { CARD_W, SKILLS, SkillCard } from "../components/SkillCard";
import { ChapterTag, ComicSurface } from "../components/Comic";
import { Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";

/*
 * SKILLS (22.3 - 33.7s)
 *
 * The camera SLIDES past the cards, rather than having each card pop into
 * place one by one. The difference matters: if cards appeared and vanished
 * at the same spot, the viewer would read it as a list. If it has to be
 * traveled to, it reads as a collection - there are five, they're spaced
 * apart, and the last one is far at the end. That's exactly the impression
 * needed for something that's for sale.
 */

const GAP = 90;
const ROW_W = SKILLS.length * CARD_W + (SKILLS.length - 1) * GAP;
/** The card row is genuinely wider than one screen - that's why the camera slides. */
const ROW_LEFT = 960 - ROW_W / 2;

export const SkillsScene: React.FC = () => {
  const frame = useCurrentFrame();

  /*
   * The title fades out as soon as the camera starts sliding past it.
   * Without this, the camera would leave it halfway through and the viewer
   * would see half a headline hanging at the left edge of the frame -
   * looking like a bug, not camera movement.
   */
  const titleOut = interpolate(frame, [190, 226], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", left: ROW_LEFT + 40, top: 96, width: 1000, opacity: titleOut }}>
        <Reveal>
          <ChapterTag>02 / Skills</ChapterTag>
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

      {/* Annotation at the right end of the row, right where the camera pushes
        in on Nullify. Counterplay is the reason skills here don't become
        pay-to-win, so it can't just be the fifth card in the list. */}
      <div
        style={{
          position: "absolute",
          left: ROW_LEFT + ROW_W + 150,
          top: 420,
          width: 400,
        }}
      >
        <Reveal delay={244}>
          {/* A SOLID amber fill with ink text, not a 10%-transparent amber with
            amber text. This is the "interrupt" beat of the whole film; it has to
            hit like a stamp, not decorate like an info box. */}
          <ComicSurface fill={C.amber} cut={24} border={4} shadow={12} halftone>
            <div style={{ padding: "26px 30px" }}>
              <div
                style={{
                  fontFamily: FONT.stamp,
                  fontSize: 28,
                  lineHeight: 1.15,
                  textTransform: "uppercase",
                  color: C.ink,
                }}
              >
                Every skill has a counter
              </div>
              <div
                style={{
                  marginTop: 14,
                  fontFamily: FONT.body,
                  fontSize: 24,
                  fontWeight: 700,
                  lineHeight: 1.45,
                  color: alpha(C.ink, 0.82),
                }}
              >
                Nullify cancels any skill as it resolves. Buying power never buys the win, it buys the read.
              </div>
            </div>
          </ComicSurface>
        </Reveal>
      </div>
    </div>
  );
};
