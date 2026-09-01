import { AT, S, WORLD, type Station } from "../timeline";

/** One camera keyframe: the world point being centered on + zoom scale. */
export interface CamKey {
  readonly f: number;
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

/**
 * Movement between stations. The camera does NOT glide straight at a fixed
 * scale: it pulls back partway, then moves in again.
 *
 * The reason isn't stylistic flair. A straight pan at scale 1 across
 * thousands of world pixels in two seconds blurs the image and the viewer
 * loses orientation: they don't know where they just moved to. By pulling
 * back briefly, the map becomes visible, the relationship between parts
 * reads, and then it's guided in toward the next destination.
 *
 * Deliberately does NOT emit an opening keyframe: the starting point is
 * inherited from the last key before this one. If it emitted its own key at
 * frame `start`, there would be two keys on the same frame and the camera
 * would jump one frame before it starts moving.
 */
const travel = (from: Station, to: Station, start: number, end: number, minScale = 0.5): CamKey[] => {
  const a = AT[from];
  const b = AT[to];
  return [
    { f: Math.round((start + end) / 2), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, s: minScale },
    { f: end, x: b.x, y: b.y, s: 1 },
  ];
};

/**
 * Scale when the camera pulls all the way back in the `reveal` scene.
 * Calculated, not guessed: it has to be small enough for the ENTIRE world
 * width to fit within the 1920px frame, with a little breathing room on
 * either side.
 */
export const WORLD_SCALE = 1920 / (WORLD.w * 1.02);

export const CAMERA: readonly CamKey[] = [
  // Hook still covers the screen; the camera is already "inside" the logo
  // and pulling back, so by the time the hook fades the motion is already
  // running, not just starting.
  { f: 0, x: AT.title.x, y: AT.title.y, s: 2.3 },
  { f: S.hook.to - 40, x: AT.title.x, y: AT.title.y, s: 1.32 },
  { f: S.title.from, x: AT.title.x, y: AT.title.y, s: 1 },
  // A slow push while the title is on screen so the frame never truly goes static.
  { f: S.title.to, x: AT.title.x + 26, y: AT.title.y, s: 1.05 },

  ...travel("title", "turn", S.title.to, S.turn.from + 130, 0.44),

  // Move in on the board right as the cursor clicks a cell: the zoom is
  // what makes one click feel like a decision, not a background animation.
  // +164 on y = the center point of the BOARD within the station (see
  // TurnScene), not the station's center point - if centered on the
  // station, the board would run off the bottom of the frame.
  { f: S.turn.from + 175, x: AT.turn.x, y: AT.turn.y + 164, s: 1.42 },
  { f: S.turn.from + 235, x: AT.turn.x, y: AT.turn.y + 164, s: 1.42 },
  // Pull back again right before the opponent calls: the "one call hits every
  // board" beat needs the player panel on the right visible too, and at 1.42 it's cropped out.
  { f: S.turn.from + 285, x: AT.turn.x, y: AT.turn.y + 40, s: 1.03 },
  { f: S.turn.to, x: AT.turn.x, y: AT.turn.y + 20, s: 1 },

  ...travel("turn", "skills", S.turn.to, S.skills.from + 120, 0.5),

  // The five skill cards are wider than one screen, so the camera slowly
  // slides across them. The cards don't "appear", they are ARRIVED AT -
  // it feels different.
  // The offsets below are calculated from the card row layout in
  // SkillsScene (a 2360px row, wider than the screen): it stops on the
  // 1-2 card pair, then slides to the 3-4 pair.
  { f: S.skills.from + 130, x: AT.skills.x - 735, y: AT.skills.y, s: 1.02 },
  { f: S.skills.from + 265, x: AT.skills.x + 245, y: AT.skills.y, s: 1.02 },
  // Punch in on Nullify + the counterplay annotation at the right end of the
  // row. Counterplay is the design point most worth remembering (it's what
  // makes skills paid-for, not pay-to-win), so it gets its own close-up.
  { f: S.skills.to, x: AT.skills.x + 1255, y: AT.skills.y + 20, s: 1.42 },

  ...travel("skills", "chain", S.skills.to, S.chain.from + 100, 0.46),

  { f: S.chain.to - 90, x: AT.chain.x, y: AT.chain.y, s: 1 },
  // Slowly descend to the contract address row at the bottom of the diagram.
  { f: S.chain.to, x: AT.chain.x, y: AT.chain.y + 150, s: 1.16 },

  ...travel("chain", "social", S.chain.to, S.social.from + 110, 0.42),

  { f: S.social.to, x: AT.social.x, y: AT.social.y + 30, s: 1.01 },

  // The payoff: pull back until the whole journey so far is visible at once.
  { f: S.reveal.to, x: WORLD.w / 2, y: WORLD.h / 2 + 60, s: WORLD_SCALE },
  // Then push back through to the logo for the closing card.
  { f: S.outro.from + 55, x: AT.title.x, y: AT.title.y, s: 1.9 },
  { f: S.outro.to, x: AT.title.x, y: AT.title.y, s: 2.15 },
];
