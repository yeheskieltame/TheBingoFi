/**
 * Live activity cards wait behind an "N new" pill instead of sliding in at
 * the top of the list: a card inserted above the pointer pushes every card
 * down, and a stamp tapped a moment later lands on the wrong one.
 *
 * `seen` holds the ids the viewer already has on screen. An unseen card at
 * least as new as the newest seen one arrived live, so it is held. An older
 * unseen card (a "Load more" page) shows straight away, and a list holding no
 * seen card at all (the first load) shows whole.
 */
export function holdBackLive<T extends { readonly id: string; readonly at: number }>(
  events: readonly T[],
  seen: ReadonlySet<string>,
): { readonly shown: readonly T[]; readonly held: number } {
  let newestSeen = -Infinity;
  for (const event of events) if (seen.has(event.id) && event.at > newestSeen) newestSeen = event.at;
  if (newestSeen === -Infinity) return { shown: events, held: 0 };
  const shown = events.filter((event) => seen.has(event.id) || event.at < newestSeen);
  return { shown, held: events.length - shown.length };
}
