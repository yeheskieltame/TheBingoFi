import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { ChapterTag, ComicSurface } from "../components/Comic";
import { Reveal, Title } from "../components/Type";
import { C, FONT, alpha } from "../theme";
import deployments from "../../../contracts/deployments/91342.json";

/*
 * ON-CHAIN (33.7 - 43.7s)
 *
 * The part most likely to lose a viewer in a web3 video, so the order is
 * flipped: the emphasis isn't "we use blockchain", it's "the chain is NOT
 * in the gameplay path". Zero transactions during a match, zero gas cost to
 * play, and a wallet is only needed if you want to OWN something.
 *
 * The contract addresses are imported directly from
 * `contracts/deployments/91342.json` - the same file the frontend and
 * server read. So on a future redeploy, the addresses in the video stay
 * correct on their own, and there's never a version of the film showing
 * stale addresses to a prospective investor.
 */

const NODES = [
  {
    title: "Web client",
    sub: "Next.js",
    note: "Guest play, no wallet needed",
    tone: C.ice,
  },
  {
    title: "Game server",
    sub: "Authoritative",
    note: "Turns, skills, win detection",
    tone: C.frost,
  },
  {
    title: "GIWA L2",
    sub: "OP Stack, 1s blocks",
    note: "Ownership and catalog only",
    tone: C.glacier,
  },
] as const;

const NODE_W = 440;
/* The gap between nodes has to fully fit the longest wire label ("on
   purchase"). At a 110px gap that label slides under the next box. */
const NODE_GAP = 150;
const ROW_LEFT = 960 - (NODES.length * NODE_W + (NODES.length - 1) * NODE_GAP) / 2;
/* The diagram is raised so the address block below it ends ABOVE the
   narration box in the bottom-left corner of the screen. With the node at
   372, the last row (SkillRegistry) would land right behind that box. */
const NODE_TOP = 330;
const NODE_H = 260;
const ADDRESS_TOP = 640;

export const ChainScene: React.FC = () => (
  <div style={{ position: "absolute", inset: 0 }}>
    <div style={{ position: "absolute", left: 78, top: 74 }}>
      <Reveal>
        <ChapterTag>03 / Architecture</ChapterTag>
      </Reveal>
      <Reveal delay={8} style={{ marginTop: 18 }}>
        <Title size={78}>Zero transactions during a match</Title>
      </Reveal>
    </div>

    {/* Wires between nodes are drawn first so the boxes sit on top of them, not the other way around. */}
    <Wires />

    {NODES.map((n, i) => (
      <Reveal
        key={n.title}
        delay={30 + i * 14}
        style={{ position: "absolute", left: ROW_LEFT + i * (NODE_W + NODE_GAP), top: NODE_TOP }}
      >
        <ComicSurface
          fill="#0b1826"
          cut={26}
          border={4}
          shadow={11}
          style={{ width: NODE_W, height: NODE_H }}
          innerStyle={{ height: NODE_H - 8, boxSizing: "border-box", padding: 30 }}
        >
          {/* A thin color strip above the title replaces a colored border:
              inside a box with an ink border, a colored edge wouldn't be visible. */}
          <div style={{ width: 64, height: 7, background: n.tone, marginBottom: 16 }} />
          <div style={{ fontFamily: FONT.display, fontSize: 40, fontWeight: 800, color: n.tone }}>{n.title}</div>
          <div
            style={{
              marginTop: 4,
              fontFamily: FONT.mono,
              fontSize: 20,
              color: alpha(C.ice, 0.6),
              letterSpacing: 0.5,
            }}
          >
            {n.sub}
          </div>
          <div
            style={{
              marginTop: 16,
              fontFamily: FONT.body,
              fontSize: 24,
              fontWeight: 600,
              lineHeight: 1.4,
              color: alpha(C.frost, 0.85),
            }}
          >
            {n.note}
          </div>
        </ComicSurface>
      </Reveal>
    ))}

    {/* The address block is CENTERED, not left-aligned like the title: the
        camera pushes in here at the end of the scene, and at that zoom
        anything hugging the station's left edge gets cropped - including
        the contract name. */}
    <Reveal delay={92} style={{ position: "absolute", left: 510, top: ADDRESS_TOP }}>
      <div
        style={{
          fontFamily: FONT.display,
          fontSize: 22,
          fontWeight: 700,
          letterSpacing: 3,
          textTransform: "uppercase",
          color: alpha(C.ice, 0.5),
        }}
      >
        Live on GIWA Sepolia, chain {deployments.chainId}, verified
      </div>
      <div style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 12 }}>
        {Object.entries(deployments.contracts).map(([name, address]) => (
          <div key={name} style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <span
              style={{
                width: 250,
                fontFamily: FONT.display,
                fontSize: 26,
                fontWeight: 700,
                color: C.frost,
              }}
            >
              {name}
            </span>
            <span style={{ fontFamily: FONT.mono, fontSize: 25, color: alpha(C.glacier, 1) }}>{address}</span>
          </div>
        ))}
      </div>
    </Reveal>
  </div>
);

/**
 * Wires between nodes with data dots traveling along them. The flow
 * direction is deliberately different: client <-> server is continuous
 * (two-way, busy), server -> L2 is occasional (one-way, rare), because
 * that's exactly what the claim is.
 */
const Wires: React.FC = () => {
  const frame = useCurrentFrame();
  const y = NODE_TOP + NODE_H / 2;
  const segments = [
    { from: ROW_LEFT + NODE_W, to: ROW_LEFT + NODE_W + NODE_GAP, dots: 4, speed: 0.02, label: "realtime" },
    {
      from: ROW_LEFT + 2 * NODE_W + NODE_GAP,
      to: ROW_LEFT + 2 * NODE_W + 2 * NODE_GAP,
      dots: 1,
      speed: 0.006,
      label: "on purchase",
    },
  ];

  const appear = interpolate(frame, [40, 62], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <div style={{ position: "absolute", inset: 0, opacity: appear }}>
      {segments.map((seg, i) => (
        <React.Fragment key={i}>
          <div
            style={{
              position: "absolute",
              left: seg.from,
              top: y - 1.5,
              width: seg.to - seg.from,
              height: 3,
              background: alpha(C.glacier, 0.45),
            }}
          />
          <div
            style={{
              position: "absolute",
              left: seg.from + (seg.to - seg.from) / 2,
              top: y + 20,
              transform: "translateX(-50%)",
              whiteSpace: "nowrap",
              fontFamily: FONT.mono,
              fontSize: 18,
              color: alpha(C.ice, 0.45),
            }}
          >
            {seg.label}
          </div>
          {Array.from({ length: seg.dots }, (_, d) => {
            const p = (frame * seg.speed + d / seg.dots) % 1;
            return (
              <div
                key={d}
                style={{
                  position: "absolute",
                  left: seg.from + (seg.to - seg.from) * p - 5,
                  top: y - 5,
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: C.frost,
                  boxShadow: `0 0 14px ${C.frost}`,
                  opacity: interpolate(p, [0, 0.12, 0.88, 1], [0, 1, 1, 0]),
                }}
              />
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
};
