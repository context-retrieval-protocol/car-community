import { parseCrontab } from "graphile-worker";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/config.js";
import { createContainer } from "../../src/container.js";

describe("Container", () => {
  const container = createContainer(loadConfig({ DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" }), { inMemoryRateLimits: true });

  it("registers jobs whose schedule graphile-worker accepts", () => {
    expect(() => parseCrontab(container.jobs.crontab())).not.toThrow();
    expect(container.jobs.names()).toContain("rate-limits:prune");
  });

  it("mounts every discovery operation", () => {
    expect(container.v1Routers.flatMap((r) => r.operations).sort()).toEqual(["getAuthority", "getEndpoints", "listAuthorities", "listDomains", "listVersions"]);
  });
});
