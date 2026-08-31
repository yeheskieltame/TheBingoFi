import globals from "globals";
import { baseConfig } from "./base.js";

/** For React/DOM libraries that render in both the browser and Node (SSR). */
export const reactLibraryConfig = [
  ...baseConfig,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      ecmaVersion: 2023,
      sourceType: "module",
    },
  },
];
