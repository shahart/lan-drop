import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.js",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: { channel: "chrome" },
  reporter: "list"
});
