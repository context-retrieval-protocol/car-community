import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { McpTestServer } from "../support/mcp-client.js";
import { AS, as, resetRegistry, seedExamples, testApp, testContainer, type TestCaller } from "../support/test-app.js";

/**
 * Authorities a host lets everyone find (Caller.alsoSeeing): a caller sees them whatever its reach, its role or their
 * own visibility, and gains nothing else from them.
 */
const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const mcp = new McpTestServer(app);

/** Group-only: payments-engineering. */
const PAYMENTS = "urn:car:globex.example:payments";
/** Signed-in only. */
const PLATFORM_SECURITY = "urn:car:acme.example:platform-security";

/** An outsider as a host makes one: no one, reaching nothing, seeing only what the host lets everyone find. */
const OUTSIDER: TestCaller = { anonymous: true, reach: {}, alwaysSees: [PAYMENTS] };
const MEMBER: TestCaller = { role: "reader", subject: "member", alwaysSees: [PAYMENTS] };
const CLIENT: TestCaller = { role: "reader", subject: "client", reach: { domains: ["urn:car:domain:security"] }, alwaysSees: [PAYMENTS] };

const ids = (body: { results: { cad: { authorityId: string } }[] }) => body.results.map((r) => r.cad.authorityId).sort();
const list = (caller: TestCaller) => request(app).get("/v1/authorities?registration=active&registration=deprecated&registration=withdrawn").set(AS, as(caller));
const path = (id: string, rest = "") => `/v1/authorities/${encodeURIComponent(id)}${rest}`;

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  mcp.start();
});
afterAll(async () => {
  await mcp.stop();
  await container.close();
});

describe("Authorities seen whatever their level", () => {
  it("are found by an outsider who reaches nothing, though the authority is group-only, and nothing else is", async () => {
    const found = await list(OUTSIDER);
    expect(ids(found.body)).toEqual([PAYMENTS]);
    expect(found.body.total).toBe(1);
    // The same outsider without them finds nothing at all.
    expect((await list({ anonymous: true, reach: {} })).body.results).toEqual([]);
  });

  it("are read in full by the outsider: description, endpoints, versions and changes", async () => {
    for (const rest of ["", "/endpoints", "/versions", "/versions/1/changes"]) {
      const res = await request(app).get(path(PAYMENTS, rest)).set(AS, as(OUTSIDER));
      expect(res.status, rest).toBe(200);
    }
    expect((await request(app).get(path(PLATFORM_SECURITY)).set(AS, as(OUTSIDER))).status).toBe(404);
  });

  it("show the outsider only the domains they name", async () => {
    const domains = await request(app).get("/v1/domains").set(AS, as(OUTSIDER));
    const listed = (domains.body.items as { id: string; authorityCount: number }[]).map((d) => [d.id, d.authorityCount]);
    expect(listed).toEqual([["urn:car:domain:payments", 1]]);
    expect(domains.body.total).toBe(1);
  });

  it("join what a member's level and a client's reach already give", async () => {
    // A reader outside payments-engineering sees the group-only authority, beside the public and signed-in ones.
    expect(ids((await list(MEMBER)).body)).toContain(PAYMENTS);
    expect(ids((await list({ role: "reader", subject: "member" })).body)).not.toContain(PAYMENTS);
    expect(ids((await list(CLIENT)).body)).toEqual(["urn:car:acme.example:platform-security", "urn:car:acme.example:security", PAYMENTS].sort());
  });

  it("do not show their visibility setting, nor let the caller change them", async () => {
    const seer = as({ role: "administrator", subject: "admin-elsewhere", reach: {}, alwaysSees: [PAYMENTS] });
    const res = await request(app).get(path(PAYMENTS)).set(AS, seer);
    expect(res.status).toBe(200);
    expect(res.body.cad.visibility).toBeUndefined();
    const status = await request(app)
      .put(path(PAYMENTS, "/status"))
      .set(AS, seer)
      .set("If-Match", res.headers.etag as string)
      .send({ registration: "suspended", operation: "available", statusDescription: "Seeing is not changing." });
    expect(status.status).toBe(403);
    const after = await request(app).get(path(PAYMENTS)).set(AS, as({ role: "reviewer", subject: "reviewer" }));
    expect(status.body.code).not.toBe("transition-not-allowed");
    expect(after.body.cad.status.registration).toBe("active");
  });

  it("are found through MCP the same way", async () => {
    const client = await mcp.connect(OUTSIDER);
    const discovered = await client.callTool({ name: "ca_discover", arguments: { domains: ["urn:car:domain:payments", "urn:car:domain:security", "urn:car:domain:architecture"] } });
    expect((discovered.structuredContent as { results: { authorityId: string }[] }).results.map((r) => r.authorityId)).toEqual([PAYMENTS]);
    const described = await client.callTool({ name: "ca_describe", arguments: { authorityId: PAYMENTS } });
    expect(described.isError).toBeFalsy();
    const other = await client.callTool({ name: "ca_describe", arguments: { authorityId: PLATFORM_SECURITY } });
    expect(other.isError).toBe(true);
    await client.close();
  });
});
