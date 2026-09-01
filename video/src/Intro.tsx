import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile } from "remotion";

import { Camera, Station } from "./camera/Camera";
import { Backdrop } from "./components/Backdrop";
import { ChainScene } from "./scenes/ChainScene";
import { Hook } from "./scenes/Hook";
import { Hud } from "./scenes/Hud";
import { Outro } from "./scenes/Outro";
import { SkillsScene } from "./scenes/SkillsScene";
import { SocialScene } from "./scenes/SocialScene";
import { TitleScene } from "./scenes/TitleScene";
import { TurnScene } from "./scenes/TurnScene";
import { C, alpha } from "./theme";
import { AT, DURATION, S } from "./timeline";

/**
 * A scene in the world: starts at frame `from`, then STAYS MOUNTED until
 * the film ends.
 *
 * This is not an oversight. A scene that gets unmounted once its chapter
 * has passed would make the final pull-back shot show an empty map - when
 * the entire point of that shot is to show that everything passed along
 * the way is still there. Each scene's "enter" animation still runs once at
 * the start, because Sequence gives it a local frame that starts from zero.
 */
const WorldScene: React.FC<{
  readonly from: number;
  readonly at: { x: number; y: number };
  readonly name: string;
  readonly children: React.ReactNode;
}> = ({ from, at, name, children }) => (
  <Sequence from={from} durationInFrames={DURATION - from} layout="none" name={name}>
    <Station at={at}>{children}</Station>
  </Sequence>
);

export const Intro: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.night }}>
    {/*
      Background music. The track is 65 seconds, the film is 63, so there's
      always a little left over - used to fade it out, not cut it off.
      Music cut off mid-note is the cheapest thing that can ruin the ending
      of a video that's otherwise polished.
    */}
    <Audio
      src={staticFile("soundtrack.m4a")}
      volume={(f) =>
        interpolate(
          f,
          [0, 20, DURATION - 60, DURATION - 6],
          // Drops to 0.42 near the end so the closing card feels like it's
          // settling down, then goes fully to zero right before the last frame.
          [0, 0.62, 0.42, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
        )
      }
    />

    <Camera>
      <Backdrop />
      <WorldScene from={S.title.from} at={AT.title} name="Title">
        <TitleScene />
      </WorldScene>
      <WorldScene from={S.turn.from} at={AT.turn} name="Turn">
        <TurnScene />
      </WorldScene>
      <WorldScene from={S.skills.from} at={AT.skills} name="Skills">
        <SkillsScene />
      </WorldScene>
      <WorldScene from={S.chain.from} at={AT.chain} name="Chain">
        <ChainScene />
      </WorldScene>
      <WorldScene from={S.social.from} at={AT.social} name="Social">
        <SocialScene />
      </WorldScene>
    </Camera>

    {/* Hook and outro live in SCREEN space, not world space: both need to
        fill the frame no matter where the camera currently is. */}
    <Sequence durationInFrames={S.hook.duration} layout="none" name="Hook">
      <Hook />
    </Sequence>

    <Hud />

    <Sequence from={S.outro.from} layout="none" name="Outro">
      <Outro />
    </Sequence>

    {/* Vignette on top of everything: draws the eye toward the center and
        hides the world's edges when the camera pulls far back. */}
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        background: `radial-gradient(ellipse at center, transparent 52%, ${alpha(C.night, 0.75)} 100%)`,
      }}
    />
  </AbsoluteFill>
);
