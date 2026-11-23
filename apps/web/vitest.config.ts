import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Vitest does not load .env into process.env. Our .env format is plain KEY=VALUE
// lines (see .env.example), so a tiny parser beats adding a dependency.
function loadDotEnv(): void {
  const path = new URL(".env", import.meta.url);
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) {
      process.env[match[1]] ??= match[2];
    }
  }
}

loadDotEnv();
// Keep test output readable; request logs are exercised, not needed on stdout.
process.env.LOG_LEVEL ??= "silent";

export default defineConfig({
  resolve: {
    alias: { "@": new URL("./src", import.meta.url).pathname },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globalSetup: ["src/test/global-setup.ts"],
    // Integration tests share one test database; sequential files keep truncation safe.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
