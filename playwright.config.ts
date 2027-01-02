import { defineConfig } from "@playwright/test";

const DEV_SERVER_URL = "http://127.0.0.1:5317";
const PREVIEW_SERVER_URL = "http://127.0.0.1:5318";
const DEV_SPECS = [
  "**/worker.spec.ts",
  "**/catalog.dev.spec.ts",
  "**/credits.dev.spec.ts",
  "**/directory-search.dev.spec.ts",
];

export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL: PREVIEW_SERVER_URL,
    trace: process.env.CI ? "retain-on-failure" : "off",
  },
  webServer: [
    {
      reuseExistingServer: !process.env.CI,
      command: "npm run dev -- --host 127.0.0.1 --port 5317 --strictPort",
      url: "http://127.0.0.1:5317/tests/worker.html",
    },
    {
      reuseExistingServer: !process.env.CI,
      command:
        "npm run build && npm run preview -- --host 127.0.0.1 --port 5318 --strictPort",
      url: "http://127.0.0.1:5318/",
    },
  ],
  projects: [
    // Production preview (5318) — user-facing journeys
    {
      name: "chromium",
      testIgnore: DEV_SPECS,
      use: {
        browserName: "chromium",
        channel: process.env.PLAYWRIGHT_CHANNEL,
        baseURL: PREVIEW_SERVER_URL,
      },
    },
    {
      name: "firefox",
      testIgnore: DEV_SPECS,
      use: { browserName: "firefox", baseURL: PREVIEW_SERVER_URL },
    },
    {
      name: "webkit",
      testIgnore: DEV_SPECS,
      use: { browserName: "webkit", baseURL: PREVIEW_SERVER_URL },
    },
    // Dev server (5317) — tests importing /src/... modules
    {
      name: "chromium-dev",
      testMatch: DEV_SPECS,
      use: {
        browserName: "chromium",
        channel: process.env.PLAYWRIGHT_CHANNEL,
        baseURL: DEV_SERVER_URL,
      },
    },
    {
      name: "firefox-dev",
      testMatch: DEV_SPECS,
      use: { browserName: "firefox", baseURL: DEV_SERVER_URL },
    },
    {
      name: "webkit-dev",
      testMatch: DEV_SPECS,
      use: { browserName: "webkit", baseURL: DEV_SERVER_URL },
    },
  ],
});
