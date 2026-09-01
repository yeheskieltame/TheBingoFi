import React from "react";
import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

import { C, FONT, alpha } from "../theme";

export interface Skill {
  readonly id: number;
  readonly file: string;
  readonly name: string;
  readonly effect: string;
  readonly tier: string;
  readonly supply: number;
  readonly tone: string;
}

/**
 * The five launch skills. All of it is pulled from what actually exists,
 * not invented for the video:
 *  - name  -> `web/src/i18n/strings.ts` (skills.effectNames)
 *  - supply -> `contracts/script/SeedSkills.s.sol`, the same numbers that
 *    are now locked in on GIWA Sepolia
 *  - tier  -> `web/src/lib/skillTier.ts` (tierForMaxSupply), including its
 *    color, so the badge in the video is the same color as the badge on /market
 *  - artwork -> the same NFT file that is sold on the marketplace
 *
 * This matters because this video is used for pitching: if the viewer opens
 * /market afterward, what they see has to be the same thing, not a mockup.
 */
export const SKILLS: readonly Skill[] = [
  {
    id: 1,
    file: "wild-daub",
    name: "Wild Daub",
    effect: "Daub one cell without it being called",
    tier: "Common",
    supply: 1000,
    tone: "#cbd5e1",
  },
  {
    id: 2,
    file: "double-call",
    name: "Double Call",
    effect: "Call two numbers in a single turn",
    tier: "Uncommon",
    supply: 500,
    tone: "#6ee7b7",
  },
  {
    id: 3,
    file: "ghost-call",
    name: "Ghost Call",
    effect: "Your call marks only your own board",
    tier: "Uncommon",
    supply: 250,
    tone: "#6ee7b7",
  },
  {
    id: 4,
    file: "cell-swap",
    name: "Cell Swap",
    effect: "Swap two cells on your own board",
    tier: "Rare",
    supply: 100,
    tone: "#a5b4fc",
  },
  {
    id: 5,
    file: "nullify",
    name: "Nullify",
    effect: "Cancel an opponent skill as it resolves",
    tier: "Super Rare",
    supply: 10,
    tone: C.amber,
  },
];

export const CARD_W = 400;

export const SkillCard: React.FC<{
  readonly skill: Skill;
  readonly delay: number;
}> = ({ skill, delay }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = spring({ frame: frame - delay, fps, config: { damping: 200, mass: 0.9 } });

  return (
    <div
      style={{
        width: CARD_W,
        opacity: t,
        transform: `translateY(${interpolate(t, [0, 1], [70, 0])}px) scale(${interpolate(t, [0, 1], [0.92, 1])})`,
      }}
    >
      <div
        style={{
          position: "relative",
          borderRadius: 28,
          overflow: "hidden",
          border: `2px solid ${alpha(skill.tone, 0.45)}`,
          boxShadow: `0 30px 80px ${alpha(C.night, 0.85)}, 0 0 60px ${alpha(skill.tone, 0.18)}`,
        }}
      >
        <Img src={staticFile(`skills/${skill.file}.png`)} style={{ width: CARD_W, display: "block" }} />
        <div
          style={{
            position: "absolute",
            top: 16,
            left: 16,
            padding: "6px 14px",
            borderRadius: 999,
            fontFamily: FONT.display,
            fontSize: 17,
            fontWeight: 800,
            letterSpacing: 1.6,
            textTransform: "uppercase",
            color: C.glacierInk,
            background: skill.tone,
          }}
        >
          {skill.tier}
        </div>
      </div>

      <div style={{ marginTop: 20 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 14 }}>
          <span style={{ fontFamily: FONT.display, fontSize: 38, fontWeight: 800, color: C.frost }}>{skill.name}</span>
          {/* Max supply on-chain. This number is what makes the tier feel real:
              "Super Rare" is just a word until the viewer sees 10 next to it. */}
          <span style={{ fontFamily: FONT.mono, fontSize: 20, fontWeight: 500, color: alpha(skill.tone, 0.9) }}>
            {skill.supply} max
          </span>
        </div>
        <div
          style={{
            marginTop: 8,
            fontFamily: FONT.body,
            fontSize: 22,
            fontWeight: 600,
            lineHeight: 1.4,
            color: alpha(C.ice, 0.78),
          }}
        >
          {skill.effect}
        </div>
      </div>
    </div>
  );
};
