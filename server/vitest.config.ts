import { defineConfig } from "vitest/config";
import { TEST_ENV } from "./tests/support/env.js";

export default defineConfig({
  test: {
    env: TEST_ENV,
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "integration",
          // tests/conformance holds CAR Working Draft 19.1, one test per MUST (plan step 15);
          // it shares the test database, so it runs in this sequential project.
          include: ["tests/integration/**/*.test.ts", "tests/conformance/**/*.test.ts"],
          globalSetup: ["tests/support/database-setup.ts"],
          // One shared test database: files run one after another.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
