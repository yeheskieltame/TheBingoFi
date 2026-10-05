/** The app's API client: bearer from the session store; a 401 signs the operator out. */

import { API_URL, createAdminApi } from "./api.ts";
import { sessionStore } from "./sessionStore.ts";

export const adminApi = createAdminApi({
  baseUrl: API_URL,
  getToken: () => sessionStore.get()?.token ?? null,
  onUnauthorized: () => sessionStore.set(null),
});
