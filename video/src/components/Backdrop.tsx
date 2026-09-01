import React from "react";
import { Img, staticFile } from "remotion";

import { AT, WORLD } from "../timeline";
import { C, alpha } from "../theme";

/**
 * World backdrop. Not just decoration: without texture, panning across empty
 * dark space looks STATIC - nothing moves across the frame, so the eye has
 * no evidence the camera is moving. This fine grid is what gives the
 * parallax, and that's the only reason the camera move reads at all.
 */
export const Backdrop: React.FC = () => (
  <div style={{ position: "absolute", inset: 0, background: C.night }}>
    {/* Frontend background art, used at the title station so the video and
        the app feel like one product from the very first frame. */}
    <Img
      src={staticFile("bg.webp")}
      style={{
        position: "absolute",
        left: AT.title.x - 2200,
        top: AT.title.y - 900,
        width: 4400,
        opacity: 0.5,
        maskImage: "radial-gradient(ellipse at center, black 25%, transparent 72%)",
      }}
    />

    {/* Fine grid + large grid: two frequencies so the parallax stays legible
        both when the camera is close (small grid) and pulled far back (large grid). */}
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundImage: [
          `linear-gradient(${alpha(C.ice, 0.035)} 1.5px, transparent 1.5px)`,
          `linear-gradient(90deg, ${alpha(C.ice, 0.035)} 1.5px, transparent 1.5px)`,
          `linear-gradient(${alpha(C.glacier, 0.09)} 3px, transparent 3px)`,
          `linear-gradient(90deg, ${alpha(C.glacier, 0.09)} 3px, transparent 3px)`,
        ].join(","),
        backgroundSize: "130px 130px, 130px 130px, 650px 650px, 650px 650px",
      }}
    />

    {/* Glow at each station: signals "something is there" even from far away,
        so the camera move feels like it's heading toward a destination, not wandering. */}
    {Object.values(AT).map((p, i) => (
      <div
        key={i}
        style={{
          position: "absolute",
          left: p.x - 1250,
          top: p.y - 1250,
          width: 2500,
          height: 2500,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${alpha(C.glacier, 0.16)} 0%, transparent 62%)`,
        }}
      />
    ))}

    {/* Lines connecting the stations. Only truly reads in the final pull-back
        shot, and that's where it does its job: the film turns out to be one map. */}
    <svg
      width={WORLD.w}
      height={WORLD.h}
      style={{ position: "absolute", inset: 0 }}
      fill="none"
      stroke={alpha(C.glacier, 0.4)}
      strokeWidth={4}
      strokeDasharray="18 22"
    >
      <path
        d={`M ${AT.title.x} ${AT.title.y + 360} C ${AT.title.x} ${AT.turn.y}, ${AT.turn.x} ${AT.title.y}, ${AT.turn.x} ${AT.turn.y - 400}`}
      />
      <path d={`M ${AT.turn.x + 800} ${AT.turn.y} L ${AT.skills.x - 1150} ${AT.skills.y}`} />
      <path d={`M ${AT.skills.x + 1150} ${AT.skills.y} L ${AT.chain.x - 1000} ${AT.chain.y}`} />
      <path
        d={`M ${AT.chain.x} ${AT.chain.y + 420} C ${AT.chain.x} ${AT.social.y}, ${AT.social.x} ${AT.chain.y}, ${AT.social.x} ${AT.social.y - 400}`}
      />
    </svg>
  </div>
);
