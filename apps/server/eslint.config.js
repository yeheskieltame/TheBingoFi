import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default [...nodeConfig, { ignores: ["dist/**"] }];
