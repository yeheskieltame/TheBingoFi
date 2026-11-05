/**
 * Process-wide per-account maps (seat names, last match, feed card gaps) must
 * not grow until the next restart. Map keeps insertion order, so re-inserting
 * on every write and dropping the first key past `max` forgets the account
 * written to longest ago.
 */

/** Past this many accounts, the least recently written one is forgotten. */
export const MAX_REMEMBERED_ACCOUNTS = 10_000;

export function setBounded<K, V>(map: Map<K, V>, key: K, value: V, max: number = MAX_REMEMBERED_ACCOUNTS): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value as K);
}
