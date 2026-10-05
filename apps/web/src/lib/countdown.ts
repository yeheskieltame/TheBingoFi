/** Whole seconds until `deadline` (epoch ms), never negative; null when there is no deadline. */
export function secondsLeft(deadline: number | undefined, now: number): number | null {
  if (deadline === undefined) return null;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
