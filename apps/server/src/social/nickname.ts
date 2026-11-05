/**
 * The display-name rule lives in @thebingofi/engine/names (shared with the web
 * app's "beat my Daily" links); this adds the server's error for a refusal.
 */
import { checkNickname } from "@thebingofi/engine/names";

import { serverError } from "../errors.ts";

export {
  checkNickname,
  MAX_NICKNAME_LENGTH,
  stripInvisible,
  unprintableReason,
  type NicknameCheck,
} from "@thebingofi/engine/names";

/** checkNickname for players: the cleaned name, or an INVALID_NICKNAME error. */
export function validateNickname(value: unknown): string {
  const result = checkNickname(value);
  if ("error" in result) throw serverError("INVALID_NICKNAME", result.error);
  return result.nickname;
}
