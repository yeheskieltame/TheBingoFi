/**
 * Same key structure as `T`, every string leaf re-typed as `string` - a
 * dictionary in another locale must carry every key of the base locale.
 *
 * Widens en's `as const` literal types back to plain, mutable `string`s: a
 * translation has to match the base locale's SHAPE, not its words. Keeping
 * the shape derived from the base dictionary (instead of a hand-written
 * interface) means a new key is a compile error in every other locale the
 * moment it lands in the base.
 */
export type Translated<T> = { -readonly [K in keyof T]: T[K] extends string ? string : Translated<T[K]> };
