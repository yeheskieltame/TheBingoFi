import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The suite asserts against NEXT_PUBLIC_APP_URL / NEXT_PUBLIC_SITE_URL, which
// `next build` and `next start` read from apps/landing/.env. Load the same file
// here so a local run sees the origins the build was made with.
// `process.loadEnvFile` never overwrites a variable already in the environment,
// so CI's values still win.
try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch {
  /* no .env: fall back to the defaults in e2e/landing.spec.ts */
}

const PORT = 3002;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // The HTML report is what makes a CI failure readable; CI uploads it.
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: BASE_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The suite runs against the production build (proxy + redirects need a server).
    command: "pnpm start",
    url: `${BASE_URL}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
