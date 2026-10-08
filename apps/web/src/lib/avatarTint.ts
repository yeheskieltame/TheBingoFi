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
 * Six deep enamels for the black-gold hall: jewel tones dark enough that the
 * gilt initials stay the brightest thing on the disc, far enough apart that
 * two nearby nicknames still land on visibly different colours. The old
 * violet/fuchsia/rose set read as stock UI swatches next to the gold.
 */
const AVATAR_TINTS = [
  "bg-[#4a1c22]", // oxblood
  "bg-[#123a3c]", // deep teal
  "bg-[#1b2a4d]", // lapis
  "bg-[#1f3a26]", // malachite
  "bg-[#3a2343]", // amethyst
  "bg-[#4a3214]", // bronze
] as const;

export function avatarTint(nickname: string): string {
  let hash = 0;
  for (let i = 0; i < nickname.length; i++) hash = (hash * 31 + nickname.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[hash % AVATAR_TINTS.length]!;
}
