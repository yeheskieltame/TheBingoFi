/** In-app links. */

export const playerHref = (id: string): string => `/players/${encodeURIComponent(id)}`;

export const matchesHref = (account?: string): string =>
  account ? `/matches?account=${encodeURIComponent(account)}` : "/matches";
