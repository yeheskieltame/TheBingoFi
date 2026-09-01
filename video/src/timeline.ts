/**
 * The single source of truth for the film's timing and layout.
 *
 * Every scene has its frame window here, and the camera path
 * (camera/path.ts) is built FROM these numbers, not from separate
 * constants. So if a scene gets extended, the camera shifts along with it
 * on its own, and there's no more "the picture has changed but the camera
 * is still at the old station".
 */

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/**
 * This film is not separate cut-together clips: every scene (besides the
 * hook and outro) lives side by side on ONE large canvas, and the camera
 * flies between them. That's what makes the final "pull way back" shot pay
 * off - the viewer only then realizes everything they saw was actually one
 * map.
 *
 * The world size is deliberately a 2:1 ratio: wide enough to separate the
 * stations without them bleeding into each other at the frame edge, but
 * still fits whole when the camera pulls back to scale 0.23.
 */
export const WORLD = { w: 8400, h: 4200 } as const;

/**
 * Center point of each station in world coordinates. Each station's content
 * is drawn at 1920x1080 around this point, so "scale: 1" = exactly one screen.
 */
export const AT = {
  title: { x: 4200, y: 700 },
  turn: { x: 1500, y: 2200 },
  skills: { x: 4200, y: 2200 },
  chain: { x: 7100, y: 2200 },
  social: { x: 4200, y: 3500 },
} as const;

export type Station = keyof typeof AT;

const scene = (from: number, duration: number) => ({
  from,
  duration,
  to: from + duration,
});

/*
 * Durations are chosen from reading speed, not taste: a short title needs
 * ~2.5 seconds on screen, an explanatory sentence needs ~4. The "turn" and
 * "skills" scenes are the longest because that's where the gameplay is
 * actually explained; if the viewer only remembers one thing from this
 * video, it has to be those two.
 */
export const S = {
  hook: scene(0, 190),
  title: scene(190, 150),
  turn: scene(340, 330),
  skills: scene(670, 340),
  chain: scene(1010, 300),
  social: scene(1310, 280),
  reveal: scene(1590, 110),
  outro: scene(1700, 190),
} as const;

export const DURATION = S.outro.to;
