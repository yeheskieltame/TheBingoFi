/**
 * Avatar tint derived from a nickname - the same person always gets the same
 * color, with no state/storage needed. Shared by every Clubhouse (née Plaza) avatar
 * (PlazaAvatar) so a nickname reads consistently across the composer, posts,
 * and replies. Previously lived inline in components/PlazaMessageList.tsx;
 * moved to lib/ once more than one component needed it (see web/README.md's
 * "Division of work": pure logic belongs in lib/, components just
 * render).
 */
/*
 * Six WARM tints (spec 2026-09-04 §1): the cool glacier/sky/indigo/teal set
 * belonged to the night world and read as foreign discs on the hall canvas.
 * All six are mid-dark so the cream initials on top stay legible, and they
 * step across the warm hues (ember -> rose -> orange -> amber) so two nearby
 * nicknames still land on visibly different colors.
 */
const AVATAR_TINTS = [
  "bg-ember/70",
  "bg-ember-deep",
  "bg-rose-700/70",
  "bg-orange-700/70",
  "bg-amber-700/70",
  "bg-yellow-800/70",
] as const;

export function avatarTint(nickname: string): string {
  let hash = 0;
  for (let i = 0; i < nickname.length; i++) hash = (hash * 31 + nickname.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[hash % AVATAR_TINTS.length]!;
}
