import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AuthorityRepository, AuthorityWriter } from "../../src/repositories/authority.repository.js";
import { EndpointCheckService } from "../../src/services/authorities/endpoint-check.service.js";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedContext, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);

const ID = "urn:car:acme.example:architecture";
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const enc = encodeURIComponent;
const example = () => structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === ID)!);
const uris = () => example().cad.mcpEndpoints.map((e) => e.uri);
const checksOf = async (id = ID) => db.endpointCheck.findMany({ where: { authority: { authorityId: id } }, orderBy: { endpointId: "asc" } });
const checkNow = (caller = publisher, query: Record<string, string | string[]> = {}, id = ID) =>
  request(app).post(`/v1/authorities/${enc(id)}/endpoint-checks`).query(query).set(AS, caller);

/** The hourly run as the job calls it, with a fixed clock. */
function scheduled(at: Date) {
  return new EndpointCheckService(
    { db, audit: undefined as never },
    new AuthorityRepository(db),
    new AuthorityWriter(db),
    probe,
    { endpointChecksEnabled: async () => (await db.settings.findUniqueOrThrow({ where: { id: 1 } })).endpointChecks },
    container.services.authorities,
    () => at,
  );
}

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  probe.silent.clear();
  probe.probed.length = 0;
});
afterAll(() => container.close());

describe("Checking endpoints on request (F22)", () => {
  it("checks every endpoint now and answers them with their newest checks", async () => {
    probe.silent.add(uris()[0] as string);
    const res = await checkNow();
    expectContract(res, "checkEndpoints", 200);
    const byId = Object.fromEntries(res.body.checks.map((c: { endpointId: string }) => [c.endpointId, c]));
    const [first, ...rest] = example().cad.mcpEndpoints;
    expect(byId[first!.endpointId]).toMatchObject({ result: "unreachable", detail: "No answer from this address." });
    for (const endpoint of rest) expect(byId[endpoint.endpointId]).toMatchObject({ result: "reachable", detail: "Answered with HTTP 405." });
    expect(probe.probed.sort()).toEqual(uris().sort());
    // What the endpoints page reads afterwards.
    const read = await request(app).get(`/v1/authorities/${enc(ID)}/endpoints`).set(AS, publisher);
    expect(read.body.checks).toEqual(res.body.checks);
  });

  it("never changes status, availability or verifications", async () => {
    const before = await db.authority.findUniqueOrThrow({ where: { authorityId: ID }, select: { registration: true, operation: true } });
    const verified = await db.verification.count({ where: { authority: { authorityId: ID }, revokedAt: null } });
    for (const uri of uris()) probe.silent.add(uri);
    expectContract(await checkNow(), "checkEndpoints", 200);
    expect(await db.authority.findUniqueOrThrow({ where: { authorityId: ID }, select: { registration: true, operation: true } })).toEqual(before);
    expect(await db.verification.count({ where: { authority: { authorityId: ID }, revokedAt: null } })).toBe(verified);
  });

  it("checks only the endpoints named, leaving the others' results as they were", async () => {
    const entry = example();
    const first = entry.cad.mcpEndpoints[0]!;
    const second = { ...first, endpointId: "gateway", uri: "https://gateway.acme.example/mcp" };
    await container.services.seed.importAuthority(seedContext, { ...entry, cad: { ...entry.cad, mcpEndpoints: [first, second] } });
    await checkNow();
    const earlier = await checksOf();
    expect(earlier.map((c) => c.endpointId)).toEqual(["gateway", "primary"]);
    const res = await checkNow(publisher, { endpointId: first.endpointId });
    expectContract(res, "checkEndpoints", 200);
    expect(res.body.checks.map((c: { endpointId: string }) => c.endpointId)).toEqual([first.endpointId]);
    const later = await checksOf();
    expect(later.map((c) => c.endpointId)).toEqual(["gateway", "primary"]);
    expect(later.find((c) => c.endpointId === "gateway")?.checkedAt).toEqual(earlier.find((c) => c.endpointId === "gateway")?.checkedAt);
  });

  it("is for publishers of the authority's namespace, and not for a withdrawn authority", async () => {
    expectContract(await checkNow(as({ role: "reader" })), "checkEndpoints", 403);
    expectContract(await checkNow(as({ role: "publisher", namespaces: ["globex.example"] })), "checkEndpoints", 403);
    await db.authority.update({ where: { authorityId: ID }, data: { registration: "withdrawn" } });
    const withdrawn = await checkNow();
    expectContract(withdrawn, "checkEndpoints", 409);
    expect(withdrawn.body.code).toBe("withdrawn");
    expect(probe.probed).toEqual([]);
  });
});

describe("The hourly checks (F22, CAR 18.2)", () => {
  it("checks every authority still offered for connection, at the hour, and skips withdrawn ones", async () => {
    const at = new Date("2026-12-24T09:00:00Z");
    const { authorities, skipped } = await scheduled(at).runScheduled();
    expect(skipped).toBe(false);
    const offered = await db.authority.count({ where: { registration: { not: "withdrawn" } } });
    expect(authorities).toBe(offered);
    const withdrawn = await db.authority.findMany({ where: { registration: "withdrawn" }, select: { id: true } });
    expect(withdrawn.length).toBeGreaterThan(0);
    expect(await db.endpointCheck.count({ where: { authorityRef: { in: withdrawn.map((w) => w.id) } } })).toBe(0);
    const checks = await checksOf();
    expect(checks.map((c) => c.checkedAt.toISOString())).toEqual(uris().map(() => at.toISOString()));
  });

  it("keeps one result per endpoint, the newest, and forgets endpoints the authority no longer lists", async () => {
    const entry = example();
    const gateway = { ...entry.cad.mcpEndpoints[0]!, endpointId: "gateway", uri: "https://gateway.acme.example/mcp" };
    await container.services.seed.importAuthority(seedContext, { ...entry, cad: { ...entry.cad, mcpEndpoints: [...entry.cad.mcpEndpoints, gateway] } });
    await scheduled(new Date("2026-12-24T09:00:00Z")).runScheduled();
    expect((await checksOf()).map((c) => c.endpointId)).toEqual(["gateway", "primary"]);
    await container.services.seed.importAuthority(seedContext, entry);
    await scheduled(new Date("2026-12-24T10:00:00Z")).runScheduled();
    const checks = await checksOf();
    expect(checks.map((c) => [c.endpointId, c.checkedAt.toISOString()])).toEqual([[entry.cad.mcpEndpoints[0]!.endpointId, "2026-12-24T10:00:00.000Z"]]);
  });

  it("does nothing while the endpoint-checks setting is off (F26)", async () => {
    await db.settings.update({ where: { id: 1 }, data: { endpointChecks: false } });
    expect(await scheduled(new Date()).runScheduled()).toEqual({ authorities: 0, skipped: true });
    expect(probe.probed).toEqual([]);
  });

  it("is registered to run every hour, beside the daily namespace recheck", () => {
    expect(container.jobs.crontab().split("\n")).toEqual(expect.arrayContaining(["0 * * * * endpoint-checks:run", "0 3 * * * namespaces:recheck"]));
  });
});
