import { defineConfig } from "@playwright/test";

/**
 * The read journey against a running registry with the examples seeded and anonymous discovery on
 * (see DEVELOPING.md, "Portal end-to-end tests"). CAR_PORTAL_URL points it elsewhere.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: process.env.CAR_PORTAL_URL ?? "http://localhost:8480", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1280, height: 880 } } },
    { name: "phone", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
});
