import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/config.js";
import { createContainer } from "../../src/container.js";
import { testDb } from "../support/database.js";

const db = testDb();
afterAll(() => db.$disconnect());

function app(probeHealthy = true) {
  return createApp(createContainer(loadConfig(process.env), { db, probes: [{ name: "jobs", healthy: () => probeHealthy }] }));
}

describe("Health endpoints (N13)", () => {
  it("answers liveness", async () => {
    const res = await request(app()).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", checks: {} });
  });

  it("is ready when the database and every probe answer", async () => {
    const res = await request(app()).get("/readyz");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", checks: { database: "ok", jobs: "ok" } });
  });

  it("is not ready when a probe fails", async () => {
    const res = await request(app(false)).get("/readyz");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "unavailable", checks: { database: "ok", jobs: "failed" } });
  });

  it("is not ready when the database does not answer", async () => {
    const config = loadConfig({ ...process.env, DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none" });
    const container = createContainer(config);
    const res = await request(createApp(container)).get("/readyz");
    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe("failed");
    await container.db.$disconnect();
  });
});
