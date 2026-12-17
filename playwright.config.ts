import { defineConfig, devices } from "@playwright/test";

try {
  process.loadEnvFile(".env.test.local");
} catch {
  // No file: the signed-in tests skip themselves.
}

const port = 3125;

export default defineConfig({
  testDir: "tests/e2e",
  // All tests share one test user, and signing out ends that user's other sessions.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    // Set E2E_BROWSER_CHANNEL=msedge or chrome to use an installed browser instead of Playwright's.
    ...devices["Desktop Chrome"],
    channel: process.env.E2E_BROWSER_CHANNEL,
  },
  webServer: {
    command: `npm run build && npm start -- -p ${port}`,
    url: `http://localhost:${port}`,
    timeout: 180_000,
  },
});
