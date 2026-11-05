/** The word filter lives in @thebingofi/engine/names (shared with the web app); Plaza's report threshold stays here. */
export { cleanText, containsBlockedWord, containsReservedName, posesAsLatin } from "@thebingofi/engine/names";

/** How many distinct players must report a Plaza message before it is hidden for everyone. */
export const REPORTS_TO_HIDE = 3;
