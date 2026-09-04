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
 * Six tints, re-picked for the night-frost + gold HALL canvas (spec
 * 2026-09-04 §1, palette corrected 2026-09-04 - see the spec's mood note).
 * The mechanical ember->arctic rename would have left two slots reusing
 * `bg-arctic`/`bg-arctic-deep` - but arctic is now the theme's own action-blue
 * accent (every button on this canvas wears it), so an avatar in that color
 * reads as a stray interactive pill and, being a blue on a blue #081120
 * canvas, doesn't separate from the ground either. Swapped those two for
 * violet/fuchsia: neither warm nor the canvas's own cool-blue, so they still
 * pop against navy without borrowing a UI-role color. The four warm hues
 * (rose/orange/amber/yellow) from the burgundy-canvas set are kept as-is -
 * warm-on-navy is a clean complementary contrast, not a clash. All six stay
 * mid-dark so the cream initials on top remain legible, and the mix (two
 * cool-leaning, four warm) still steps far enough apart that two nearby
 * nicknames land on visibly different colors.
 */
const AVATAR_TINTS = [
  "bg-violet-700/70",
  "bg-fuchsia-700/70",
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
