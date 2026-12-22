import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RateLimitRepository } from "../../src/repositories/rate-limit.repository.js";
import { RATE_LIMITS } from "../../src/services/rate-limit/rate-limiter.js";
import { testDb } from "../support/database.js";
import { AS, as, resetRegistry, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
// Two instances sharing one database, as behind a load balancer (N3).
const one = testContainer(db, { inMemoryRateLimits: false });
const two = testContainer(db, { inMemoryRateLimits: false });

beforeAll(() => resetRegistry(db, { anonymousDiscovery: true }));
afterAll(async () => {
  await one.close();
  await two.close();
});

describe("Rate limits (N8)", () => {
  it(`allows ${RATE_LIMITS.anonymous} requests a minute without sign-in, counted across instances, then answers 429`, async () => {
    const apps = [testApp(one), testApp(two)];
    for (let i = 0; i < RATE_LIMITS.anonymous; i++) {
      const res = await request(apps[i % 2]!).get("/v1/domains");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-remaining"]).toBe(String(RATE_LIMITS.anonymous - i - 1));
    }
    const over = await request(apps[0]!).get("/v1/domains");
    expect(over.status).toBe(429);
    expect(over.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(Number(over.headers["retry-after"])).toBeGreaterThan(0);
    expect(over.body.code).toBe("too-many-requests");
  });

  it(`gives each signed-in caller their own allowance of ${RATE_LIMITS.signedIn}`, async () => {
    const res = await request(testApp(one)).get("/v1/domains").set(AS, as({ role: "reader", subject: "fresh-reader" }));
    expect(res.status).toBe(200);
    expect(res.headers["ratelimit-limit"]).toBe(String(RATE_LIMITS.signedIn));
    expect(res.headers["ratelimit-remaining"]).toBe(String(RATE_LIMITS.signedIn - 1));
  });

  it("does not count health checks", async () => {
    const res = await request(testApp(one)).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.headers["ratelimit-limit"]).toBeUndefined();
  });

  it("prunes ended windows", async () => {
    await db.rateLimit.create({ data: { key: "old", points: 1, expire: BigInt(Date.now() - 1000) } });
    expect(await new RateLimitRepository(db).pruneExpired()).toBeGreaterThanOrEqual(1);
    expect(await db.rateLimit.count({ where: { key: "old" } })).toBe(0);
  });
});
