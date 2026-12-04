import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:5198", viewport: { width: 1440, height: 1000 } },
  webServer: {
    command: "node tests/browser/server.mjs",
    url: "http://127.0.0.1:5198",
    reuseExistingServer: false,
  },
});
