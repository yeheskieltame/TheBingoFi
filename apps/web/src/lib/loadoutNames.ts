/**
 * A lobby seat's loadout as skill names. The wire carries on-chain token ids
 * (LobbyPlayerView.loadout), which mean nothing to a player, so each id is
 * looked up in the catalog (skillId -> effectType) and named in the active
 * locale. An id the catalog doesn't know yet (still loading, or a newer
 * listing) falls back to "#<id>".
 */
export function loadoutNames(
  skillIds: readonly number[],
  effectOf: ReadonlyMap<number, string>,
  names: Readonly<Record<string, string>>,
): string {
  return skillIds
    .map((id) => {
      const effectType = effectOf.get(id);
      return (effectType === undefined ? undefined : names[effectType]) ?? `#${id}`;
    })
    .join(", ");
}
