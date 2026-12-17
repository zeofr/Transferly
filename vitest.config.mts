import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

try {
  process.loadEnvFile(".env.test.local");
} catch {
  // No file: integration tests skip themselves.
}

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // The integration tests talk to a remote database, where one test takes several seconds.
  test: { fileParallelism: false, testTimeout: 120_000, hookTimeout: 120_000 },
});
