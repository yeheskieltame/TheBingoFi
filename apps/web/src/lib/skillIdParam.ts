/**
 * `/market/[skillId]` route parameter -> the on-chain skill id, or `null`
 * when the segment is not one (the page turns that into `notFound()`).
 *
 * A URL segment is an arbitrary string typed by anyone, so this deliberately
 * does NOT go through `Number()` alone: that would accept `"1e3"`, `" 3"`,
 * `"0x2"`, `"1.5"` and `"Infinity"`, none of which is a skill id, and it
 * would silently round 16+ digit input into a different (safe-integer)
 * number. Matching the digits FIRST and only then converting keeps the
 * accepted set exactly "a positive integer that survives the round trip".
 *
 * 9 digits is the cap because `SkillRegistry.nextSkillId` grows one drop at a
 * time - a billion skill ids is already far past anything the catalog can
 * hold, and the bound is what keeps the result inside `Number.MAX_SAFE_INTEGER`
 * without a second check.
 *
 * Leading zeros are accepted (`"007"` -> 7): the page keys off the NUMBER
 * only, so the two URLs render the same codex page rather than one of them
 * 404ing on a cosmetic difference.
 *
 * Kept in `lib/` (not inside the route file) so the rule is unit-testable
 * without React or a Next request - see web/README.md's lib/hooks vs
 * components/app division.
 */
const SKILL_ID_PATTERN = /^[0-9]{1,9}$/;

export function parseSkillIdParam(raw: string): number | null {
  if (!SKILL_ID_PATTERN.test(raw)) return null;
  const skillId = Number(raw);
  // Skill ids start at 1 (contracts/src/SkillRegistry.sol's `nextSkillId`
  // starts there), so "0" is not a page even though it is digits.
  return skillId < 1 ? null : skillId;
}
