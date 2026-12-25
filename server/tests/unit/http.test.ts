import express, { type RequestHandler } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/config.js";
import { createContainer } from "../../src/container.js";
import { Contracts } from "../../src/lib/contracts.js";
import { NotFoundError } from "../../src/lib/errors.js";
import type { AccessPolicy } from "../../src/lib/http/access-policy.js";
import { BaseController } from "../../src/lib/http/base-controller.js";
import { BaseRouter } from "../../src/lib/http/base-router.js";
import { Reply } from "../../src/lib/http/reply.js";
import { signedIn } from "../support/fixtures.js";

/** Stands in for a service: records what the controller passed it. */
class EchoService {
  async echo(input: unknown) {
    return { received: input };
  }
}

class EchoController extends BaseController<EchoService> {
  constructor() {
    super(new EchoService());
  }
  list = this.action((_ctx, input) => this.service.echo(input.query));
  returnDraft = this.action(async (_ctx, input) => Reply.created(await this.service.echo(input.body), "/v1/drafts/x"));
  missing = this.action(async () => {
    throw new NotFoundError();
  });
  settings = this.action(async () => Reply.noContent());
}

const TEST_CALLER_HEADER = "x-test-role";

/** Mounts real contract operations; a test-only middleware sets the caller from a header. */
class EchoRouter extends BaseRouter {
  constructor(policy: AccessPolicy, controller = new EchoController()) {
    super({ contracts: Contracts.instance(), accessPolicy: policy });
    const asCaller: RequestHandler = (req, _res, next) => {
      const role = req.get(TEST_CALLER_HEADER);
      if (role) req.context = { ...req.context, caller: role === "none" ? signedIn(undefined) : signedIn(role as "reader") };
      next();
    };
    this.router.use(asCaller);
    this.operation("listAuthorities", controller.list)
      .operation("returnDraft", controller.returnDraft)
      .operation("getAuthority", controller.missing)
      .operation("putSettings", controller.settings);
  }
}

function appWith(anonymousAllowed: boolean, env: Record<string, string> = {}) {
  const container = createContainer(loadConfig({ DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none", PORTAL_DIST: "./none", ...env }), {
    inMemoryRateLimits: true,
  });
  // Only the test router: the real ones need a database.
  container.v1Routers = [new EchoRouter({ anonymousDiscoveryAllowed: async () => anonymousAllowed })];
  return createApp(container);
}

const DRAFT_ID = "0b8f8f2e-6a1d-4c55-9a51-7d3f1c0e6a10";

describe("Contract operations over HTTP", () => {
  let open: ReturnType<typeof appWith>;
  let closed: ReturnType<typeof appWith>;
  beforeEach(() => {
    open = appWith(true);
    closed = appWith(false);
  });

  it("passes checked, coerced and defaulted input to the controller", async () => {
    const res = await request(open).get("/v1/authorities?limit=5&registration=active");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: { limit: 5, registration: ["active"], sort: "name" } });
  });

  it("lets anonymous callers in only while anonymous discovery is on", async () => {
    const res = await request(closed).get("/v1/authorities");
    expect(res.status).toBe(401);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(res.headers["www-authenticate"]).toBe("Bearer");
    expect(res.body.code).toBe("sign-in-required");
  });

  it("lets a reader in when anonymous discovery is off", async () => {
    const res = await request(closed).get("/v1/authorities").set(TEST_CALLER_HEADER, "reader");
    expect(res.status).toBe(200);
  });

  it("refuses a signed-in caller below the operation's minimum role with 403", async () => {
    const res = await request(open)
      .put("/v1/settings")
      .set(TEST_CALLER_HEADER, "reviewer")
      .send({ name: "n", operator: "o", contact: "c", reviewRequired: true, anonymousDiscovery: false, endpointChecks: true });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("role-required");
  });

  it("refuses an anonymous caller on an operation that needs a role with 401, whatever the setting", async () => {
    const res = await request(open).post(`/v1/drafts/${DRAFT_ID}/return`).set("If-Match", '"1"').send({ note: "x" });
    expect(res.status).toBe(401);
  });

  it("checks role before the request, so callers learn nothing from validation", async () => {
    const res = await request(closed).post("/v1/drafts/not-a-uuid/return");
    expect(res.status).toBe(401);
  });

  it("answers invalid input with 400 and every failed check", async () => {
    const res = await request(open).get("/v1/authorities?limit=500&sort=rank");
    expect(res.status).toBe(400);
    expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(["/query/limit", "/query/sort"]);
    expect(res.body.errors.every((e: { check: string; passed: boolean }) => e.check === "schema" && !e.passed)).toBe(true);
  });

  it("checks path, header and body together", async () => {
    const res = await request(open).post("/v1/drafts/not-a-uuid/return").set(TEST_CALLER_HEADER, "reviewer").send({});
    expect(res.status).toBe(400);
    expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(["/body/note", "/header/if-match", "/path/draftId"]);
  });

  it("returns the controller's Reply: status, headers and body", async () => {
    const res = await request(open)
      .post(`/v1/drafts/${DRAFT_ID}/return`)
      .set(TEST_CALLER_HEADER, "reviewer")
      .set("If-Match", '"1"')
      .send({ note: "Add the limitations." });
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe("/v1/drafts/x");
    expect(res.body).toEqual({ received: { note: "Add the limitations." } });
  });

  it("names a created resource under the path the registry is mounted at, or the path of PUBLIC_URL", async () => {
    const returned = (app: Parameters<typeof request>[0], path: string) =>
      request(app).post(path).set(TEST_CALLER_HEADER, "reviewer").set("If-Match", '"1"').send({ note: "x" });
    const mounted = express().use("/t/acme", open);
    expect((await returned(mounted, `/t/acme/v1/drafts/${DRAFT_ID}/return`)).headers.location).toBe("/t/acme/v1/drafts/x");
    const proxied = appWith(true, { PUBLIC_URL: "https://example.org/registry/" });
    expect((await returned(proxied, `/v1/drafts/${DRAFT_ID}/return`)).headers.location).toBe("/registry/v1/drafts/x");
  });

  it("sends 204 without a body", async () => {
    const res = await request(open)
      .put("/v1/settings")
      .set(TEST_CALLER_HEADER, "administrator")
      .set("If-Match", "\"1\"")
      .send({ name: "n", operator: "o", contact: "c", reviewRequired: true, anonymousDiscovery: false, endpointChecks: true });
    expect(res.status).toBe(204);
    expect(res.text).toBe("");
  });

  it("answers errors thrown by services as problems", async () => {
    const res = await request(open).get("/v1/authorities/urn%3Acar%3Aacme.example%3Amissing");
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ status: 404, code: "not-found", title: "Not found, or not visible to you" });
  });

  it("answers malformed JSON with 400", async () => {
    const res = await request(open)
      .post(`/v1/drafts/${DRAFT_ID}/return`)
      .set(TEST_CALLER_HEADER, "reviewer")
      .set("If-Match", '"1"')
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("invalid-json");
  });

  it("answers a body over the limit with 400", async () => {
    const res = await request(open)
      .post(`/v1/drafts/${DRAFT_ID}/return`)
      .set(TEST_CALLER_HEADER, "reviewer")
      .set("If-Match", '"1"')
      .send({ note: "x".repeat(400 * 1024) });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("too-large");
  });

  it("answers unknown paths with a 404 problem", async () => {
    for (const path of ["/v1/nothing-here", "/elsewhere"]) {
      const res = await request(open).get(path);
      expect(res.status).toBe(404);
      expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    }
  });

  it("echoes a well-formed X-Request-Id and replaces a malformed one", async () => {
    const kept = await request(open).get("/v1/authorities").set("X-Request-Id", "abc-123");
    expect(kept.headers["x-request-id"]).toBe("abc-123");
    const replaced = await request(open).get("/v1/authorities").set("X-Request-Id", "bad id with spaces");
    expect(replaced.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("does not advertise the framework", async () => {
    const res = await request(open).get("/v1/authorities");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

});
