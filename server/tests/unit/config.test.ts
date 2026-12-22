import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/config.js";

const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/car" };

describe("loadConfig", () => {
  it("applies defaults", () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({ PORT: 8480, RUN_JOBS_IN_PROCESS: true, CORS_ORIGINS: [], TRUST_PROXY: 0, LOG_LEVEL: "info" });
  });

  it("stops at start when a required value is missing or malformed", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...base, PORT: "eighty" })).toThrow(/PORT/);
  });

  it("reads lists and switches", () => {
    const config = loadConfig({ ...base, CORS_ORIGINS: "https://a.example, https://b.example", RUN_JOBS_IN_PROCESS: "false" });
    expect(config.CORS_ORIGINS).toEqual(["https://a.example", "https://b.example"]);
    expect(config.RUN_JOBS_IN_PROCESS).toBe(false);
  });
});
