import React from "react";
import { interpolate, random, useCurrentFrame } from "remotion";

import { SpeedLines } from "../components/Comic";
import { LOGO_ON, LogoMark } from "../components/Logo";
import { C, FONT, alpha } from "../theme";
import { HEIGHT, S, WIDTH } from "../timeline";

/*
 * HOOK (0 - 6.3s)
 *
 * A single visual idea: CHAOS BECOMES ORDER.
 *
 * 75 numbers scattered randomly across the screen - that's bingo as people
 * know it, balls tumbling, nothing you can do about it. Then everything
 * freezes, and the numbers get pulled into the nine grid positions of the
 * TheBingoFi logo.
 *
 * This transition was chosen because our logo HAPPENS to be a 3x3 grid - so
 * "random numbers settling into structure" isn't a metaphor bolted on, it's
 * literally the brand's shape. The viewer hasn't been told anything about
 * the product yet, but has already received the core claim: what used to be
 * chance now has a shape.
 */

const COUNT = 75;
const FREEZE = 74; // frame when the chaos stops
const PULL_END = 138; // frame when every number is in its logo position

interface Speck {
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly drift: number;
  readonly cell: number;
  readonly seed: number;
}

/** The logo's nine grid points, in screen coordinates, where the numbers settle. */
const logoSlots = (): readonly { x: number; y: number }[] => {
  const size = 300;
  const gap = size * 0.055;
  const cell = (size - gap * 2) / 3;
  const originX = WIDTH / 2 - size / 2 + cell / 2;
  const originY = HEIGHT / 2 - size / 2 + cell / 2;
  return LOGO_ON.map((_, i) => ({
    x: originX + (i % 3) * (cell + gap),
    y: originY + Math.floor(i / 3) * (cell + gap),
  }));
};

const SLOTS = logoSlots();

const SPECKS: readonly Speck[] = Array.from({ length: COUNT }, (_, i): Speck => {
  /*
   * Remotion's `random()` is deterministic per-seed - mandatory here,
   * because Math.random() would produce a different layout on every frame
   * that gets rendered (and distributed rendering would make the frames
   * not line up).
   */
  const cellPool = LOGO_ON.flatMap((on, idx) => (on ? [idx] : []));
  return {
    n: 1 + Math.floor(random(`n${i}`) * 25),
    x: random(`x${i}`) * WIDTH,
    y: random(`y${i}`) * HEIGHT,
    size: 26 + random(`s${i}`) * 54,
    drift: (random(`d${i}`) - 0.5) * 260,
    cell: cellPool[Math.floor(random(`c${i}`) * cellPool.length)] ?? 4,
    seed: random(`p${i}`),
  };
});

export const Hook: React.FC = () => {
  const frame = useCurrentFrame();

  /* Numbers get pulled into the logo, then the real logo takes over. */
  const pull = interpolate(frame, [FREEZE, PULL_END], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const logoIn = interpolate(frame, [PULL_END - 26, PULL_END + 6], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  /* The hook fades into the title scene rather than cutting: the camera is already moving underneath it. */
  const out = interpolate(frame, [S.hook.to - 26, S.hook.to], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ position: "absolute", inset: 0, background: C.night, opacity: out }}>
      {SPECKS.map((p, i) => {
        const slot = SLOTS[p.cell] ?? { x: WIDTH / 2, y: HEIGHT / 2 };

        /*
         * Time itself STOPS chaos at FREEZE. This is what makes "freezing"
         * read: if the numbers were still drifting while being pulled, the
         * viewer would just see one continuous motion, not two acts -
         * chaotic, then ordered.
         */
        const t = Math.min(frame, FREEZE);
        const chaosX = p.x + Math.sin(t / 24 + p.seed * 9) * p.drift * 0.25;
        const chaosY = ((p.y + t * (0.6 + p.seed * 1.4)) % (HEIGHT + 160)) - 80;

        const x = interpolate(pull, [0, 1], [chaosX, slot.x]);
        const y = interpolate(pull, [0, 1], [chaosY, slot.y]);
        const scale = interpolate(pull, [0, 1], [1, 0.15]);

        /* Random flicker during the chaotic phase; fully dark once settled. */
        const flicker = 0.25 + Math.abs(Math.sin(t / 9 + p.seed * 20)) * 0.55;
        const opacity = interpolate(pull, [0, 0.75, 1], [flicker, 0.5, 0]);

        return (
          <span
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              transform: `translate(-50%, -50%) scale(${scale})`,
              fontFamily: FONT.display,
              fontWeight: 800,
              fontSize: p.size,
              color: p.seed > 0.72 ? C.glacier : alpha(C.ice, 0.85),
              opacity,
            }}
          >
            {p.n}
          </span>
        );
      })}

      {/*
        Impact flash + speed lines right at the moment the chaos stops.
        Without this, "freezing" is just a change of speed - something easy
        to miss. With the impact, the viewer feels SOMETHING STOPPED IT,
        and that's the correct reading: someone took control of the draw.
      */}
      <SpeedLines
        progress={interpolate(frame, [FREEZE, FREEZE + 26], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: C.frost,
          opacity: interpolate(frame, [FREEZE - 2, FREEZE, FREEZE + 9], [0, 0.5, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        }}
      />

      {/* The real logo takes over right as the numbers go dark in position. */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: `translate(-50%, -50%) scale(${interpolate(logoIn, [0, 1], [0.86, 1])})`,
          opacity: logoIn,
        }}
      >
        <LogoMark size={300} glow={logoIn} />
      </div>

      <Line text="Bingo is luck." from={16} to={FREEZE + 4} />
      <Line text="We turned it into a decision." from={FREEZE + 8} to={PULL_END - 20} accent />
    </div>
  );
};

/** One line of the opening copy, at the bottom center of the screen. */
const Line: React.FC<{
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly accent?: boolean;
}> = ({ text, from, to, accent = false }) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [from, from + 12, to - 8, to], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (t <= 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 210,
        textAlign: "center",
        opacity: t,
        transform: `translateY(${interpolate(t, [0, 1], [18, 0])}px)`,
        fontFamily: FONT.display,
        fontWeight: 800,
        fontSize: 78,
        letterSpacing: -1,
        color: accent ? C.frost : alpha(C.ice, 0.75),
        /* A solid, offset ink shadow rather than a soft glow: the letters
           read like comic lettering printed on a panel. */
        textShadow: `5px 5px 0 ${C.ink}, 0 12px 60px ${C.night}`,
      }}
    >
      {text}
    </div>
  );
};
