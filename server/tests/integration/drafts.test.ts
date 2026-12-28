import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedContext, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);

const NEW_ID = "urn:car:acme.example:records-retention";
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const globexPublisher = as({ role: "publisher", namespaces: ["globex.example"] });
const reviewer = as({ role: "reviewer" });
const PROVIDER = { providerId: "https://provider.example", name: "Provider", uri: "https://provider.example" };
const ORGANIZATION = { organizationId: "urn:car:provider:provider.example:org:o42", name: "Acme" };

/** A complete CAD for a new authority under acme.example, built from an example so it passes every check. */
function newCad(over: Record<string, unknown> = {}): Record<string, unknown> {
  const base = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === "urn:car:acme.example:architecture")!.cad) as Record<string, unknown>;
  return {
    ...base,
    authorityId: NEW_ID,
    name: "Records Retention Authority",
    domains: [{ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality" }],
    mcpEndpoints: [{ ...(base.mcpEndpoints as Record<string, unknown>[])[0], uri: "https://records.acme.example/mcp" }],
    ...over,
  };
}

const create = (cad: Record<string, unknown> = newCad(), caller = publisher) =>
  request(app).post("/v1/drafts").set(AS, caller).send({ cad, visibility: { level: "public" } });
const save = (id: string, etag: string, cad: Record<string, unknown>, caller = publisher) =>
  request(app).put(`/v1/drafts/${id}`).set(AS, caller).set("If-Match", etag).send({ cad, visibility: { level: "signed-in" } });
const check = (id: string, caller = publisher) => request(app).post(`/v1/drafts/${id}/check`).set(AS, caller);
const results = (body: { checks: { check: string; passed: boolean; path?: string; message?: string }[] }, name: string) => body.checks.filter((c) => c.check === name);

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ where: { name: { in: ["acme.example", "globex.example"] } }, data: { state: "verified", verifiedAt: new Date() } });
  probe.silent.clear();
});
afterAll(() => container.close());

describe("Creating, reading and listing drafts (F9)", () => {
  it("starts a draft for a new authority, with its ETag and address", async () => {
    const res = await create();
    expectContract(res, "createDraft", 201);
    expect(res.body).toMatchObject({ state: "draft", authorityId: NEW_ID, createdBy: "kc|pat", checks: [], visibility: { level: "public" } });
    expect(res.body.baseVersion).toBeUndefined();
    expect(res.headers.etag).toBe('"1"');
    expect(res.headers.location).toBe(`/v1/drafts/${res.body.id}`);
    expect(await db.auditEvent.count({ where: { action: "draft.created", subject: NEW_ID, detail: { path: ["draftId"], equals: res.body.id } } })).toBe(1);
  });

  it("starts a change when the identifier is already published, and shows what changed", async () => {
    const id = "urn:car:acme.example:architecture";
    const current = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === id)!.cad) as Record<string, unknown>;
    const created = await create({ ...current, description: "Revised." });
    expectContract(created, "createDraft", 201);
    expect(created.body).toMatchObject({ baseVersion: "1", changes: [{ path: "/description", after: "Revised." }] });
  });

  it("needs the identifier from the start, under a namespace the caller may publish to (F24)", async () => {
    const { authorityId: _id, ...withoutId } = newCad();
    expect((await create(withoutId)).body).toMatchObject({ status: 400, code: "identifier-required" });
    expect((await create(newCad({ authorityId: "urn:car:globex.example:x" }))).body).toMatchObject({ status: 403, code: "namespace-not-allowed" });
  });

  it("refuses a draft under a namespace barred to the caller, even to an administrator, and lets it publish elsewhere", async () => {
    const barredAdmin = as({ role: "administrator", subject: "kc|ada", barred: ["acme.example"] });
    expect((await create(newCad(), barredAdmin)).body).toMatchObject({ status: 403, code: "namespace-not-allowed" });
    expect((await create(newCad({ authorityId: "urn:car:globex.example:records" }), barredAdmin)).status).toBe(201);
    // Without the bar, the same administrator may.
    expect((await create(newCad(), as({ role: "administrator", subject: "kc|ada" }))).status).toBe(201);
  });

  it("lets a caller limited to some names under a namespace publish those only", async () => {
    const named = as({ role: "publisher", subject: "client:provider", namespaces: ["acme.example"], namedOnly: { "acme.example": [NEW_ID] } });
    expect((await create(newCad({ authorityId: "urn:car:acme.example:other-name" }), named)).body).toMatchObject({ status: 403, code: "authority-not-allowed" });
    expect((await create(newCad(), named)).status).toBe(201);
  });

  it("lets a caller limited to a prefix under a namespace publish the names that begin with it", async () => {
    const prefixed = as({ role: "publisher", subject: "client:provider", namespaces: ["acme.example"], namedOnly: { "acme.example": [] }, prefixes: { "acme.example": ["urn:car:acme.example:records-"] } });
    expect((await create(newCad(), prefixed)).status).toBe(201);
    expect((await create(newCad({ authorityId: "urn:car:acme.example:other-name" }), prefixed)).body).toMatchObject({ status: 403, code: "authority-not-allowed" });
  });

  it("checks a draft against the names its caller may publish, and leaves barred namespaces out of the caller's session", async () => {
    const other = "urn:car:acme.example:other-name";
    const created = await create(newCad({ authorityId: other }), as({ role: "administrator", subject: "kc|ada" }));
    expect(created.status).toBe(201);
    const named = as({ role: "publisher", subject: "client:provider", namespaces: ["acme.example"], namedOnly: { "acme.example": [NEW_ID] } });
    const checked = await check(created.body.id, named);
    expect(results(checked.body, "namespace")).toEqual([expect.objectContaining({ passed: false, message: `you may not publish ${other}` })]);
    const session = await request(app).get("/auth/session").set(AS, as({ role: "publisher", namespaces: ["acme.example", "globex.example"], barred: ["acme.example"] }));
    expect(session.body.namespaces).toEqual(["globex.example"]);
  });

  it("accepts a CAD naming its organization and its CA Provider (CAR 0.12, sections 8.2 and 8.5)", async () => {
    const created = await create(newCad({ organization: ORGANIZATION, provider: PROVIDER }));
    expect(created.status).toBe(201);
    const checked = await check(created.body.id);
    expect(results(checked.body, "schema")).toEqual([{ check: "schema", passed: true }]);
    expect(results(checked.body, "namespace")).toEqual([{ check: "namespace", passed: true }]);
  });

  it("refuses an organization or provider that is not the 0.12 shape", async () => {
    const created = await create(newCad({ organization: { organizationId: "not a uri", name: "Acme" }, provider: { providerId: PROVIDER.providerId } }));
    const failed = results((await check(created.body.id)).body, "schema").map((c) => c.path);
    expect(failed).toEqual(["/cad/organization/organizationId", "/cad/provider/name", "/cad/provider/uri"]);
  });

  it("makes a caller that declares for a provider name that provider, and the organization it serves when it names one", async () => {
    const declaring = as({ role: "publisher", subject: "client:provider", namespaces: ["acme.example"], declares: { providerId: PROVIDER.providerId, organizationId: ORGANIZATION.organizationId } });
    const namespaceChecks = async (cad: Record<string, unknown>) => {
      const created = await create(cad, declaring);
      expect(created.status).toBe(201);
      const out = results((await check(created.body.id, declaring)).body, "namespace");
      await db.draft.deleteMany({ where: { id: created.body.id } });
      return out;
    };
    expect(await namespaceChecks(newCad())).toEqual([expect.objectContaining({ passed: false, path: "/cad/provider/providerId", message: `must be ${PROVIDER.providerId}` })]);
    expect(await namespaceChecks(newCad({ provider: { ...PROVIDER, providerId: "https://other.example" } }))).toEqual([
      expect.objectContaining({ passed: false, path: "/cad/provider/providerId" }),
    ]);
    expect(await namespaceChecks(newCad({ provider: PROVIDER, organization: { ...ORGANIZATION, organizationId: "urn:car:provider:provider.example:org:o43" } }))).toEqual([
      expect.objectContaining({ passed: false, path: "/cad/organization/organizationId", message: `must be ${ORGANIZATION.organizationId}` }),
    ]);
    expect(await namespaceChecks(newCad({ provider: PROVIDER }))).toEqual([{ check: "namespace", passed: true }]);
    expect(await namespaceChecks(newCad({ provider: PROVIDER, organization: ORGANIZATION }))).toEqual([{ check: "namespace", passed: true }]);
  });

  it("keeps at most one open draft per authority", async () => {
    await create();
    const second = await create();
    expectContract(second, "createDraft", 409);
    expect(second.body.code).toBe("draft-exists");
  });

  it("lists drafts under the caller's namespaces; reviewers see every draft, and can ask for one state", async () => {
    await create();
    await create(newCad({ authorityId: "urn:car:globex.example:billing" }), globexPublisher);
    const mine = await request(app).get("/v1/drafts").set(AS, publisher);
    expectContract(mine, "listDrafts", 200);
    expect(mine.body.items.map((d: { authorityId: string }) => d.authorityId)).toEqual([NEW_ID]);
    const all = await request(app).get("/v1/drafts").set(AS, reviewer);
    expect(all.body.total).toBe(2);
    expect((await request(app).get("/v1/drafts").query({ state: "in_review" }).set(AS, reviewer)).body.items).toEqual([]);
  });

  it("answers a draft under another namespace as not found (F17)", async () => {
    const { body } = await create();
    expectContract(await request(app).get(`/v1/drafts/${body.id}`).set(AS, globexPublisher), "getDraft", 404);
    expectContract(await request(app).get(`/v1/drafts/${body.id}`).set(AS, publisher), "getDraft", 200);
  });

  it("is closed to readers", async () => {
    expect((await request(app).get("/v1/drafts").set(AS, as({ role: "reader" }))).status).toBe(403);
  });
});

describe("Saving drafts", () => {
  it("saves with the ETag read, gives a new one, and clears the earlier checks", async () => {
    const { body, headers } = await create();
    await check(body.id);
    const saved = await save(body.id, headers.etag as string, newCad({ name: "Retention Authority" }));
    expectContract(saved, "saveDraft", 200);
    expect(saved.headers.etag).toBe('"2"');
    expect(saved.body).toMatchObject({ cad: { name: "Retention Authority" }, checks: [], visibility: { level: "signed-in" } });
  });

  it("refuses a save without If-Match, and one made from an older read (412)", async () => {
    const { body } = await create();
    expect((await request(app).put(`/v1/drafts/${body.id}`).set(AS, publisher).send({ cad: newCad(), visibility: { level: "public" } })).status).toBe(400);
    await save(body.id, '"1"', newCad());
    const stale = await save(body.id, '"1"', newCad({ name: "Lost update" }));
    expectContract(stale, "saveDraft", 412);
  });

  it("lets only one of two saves from the same read win", async () => {
    const { body } = await create();
    const [a, b] = await Promise.all([save(body.id, '"1"', newCad({ name: "A" })), save(body.id, '"1"', newCad({ name: "B" }))]);
    expect([a.status, b.status].sort()).toEqual([200, 412]);
  });

  it("lets a new authority's identifier change, but not a published one's", async () => {
    const { body } = await create();
    const renamed = await save(body.id, '"1"', newCad({ authorityId: "urn:car:acme.example:retention" }));
    expect(renamed.body.authorityId).toBe("urn:car:acme.example:retention");
    const current = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === "urn:car:acme.example:architecture")!.cad) as Record<string, unknown>;
    const change = await create(current);
    const moved = await save(change.body.id, '"1"', { ...current, authorityId: "urn:car:acme.example:elsewhere" });
    expectContract(moved, "saveDraft", 409);
    expect(moved.body.code).toBe("identifier-fixed");
  });

  it("discards a draft", async () => {
    const { body } = await create();
    expect((await request(app).delete(`/v1/drafts/${body.id}`).set(AS, publisher)).status).toBe(204);
    expectContract(await request(app).get(`/v1/drafts/${body.id}`).set(AS, publisher), "getDraft", 404);
    expect(await db.auditEvent.count({ where: { action: "draft.discarded", subject: NEW_ID, detail: { path: ["draftId"], equals: body.id } } })).toBe(1);
  });
});

describe("The six checks (F10, decision 10)", () => {
  it("passes a complete draft on every check, and keeps the results with the draft", async () => {
    const { body } = await create();
    const res = await check(body.id);
    expectContract(res, "checkDraft", 200);
    expect(res.body).toEqual({
      passed: true,
      checks: ["schema", "identifier", "namespace", "endpoint", "selector", "overlap"].map((name) => ({ check: name, passed: true })),
    });
    expect(probe.probed).toContain("https://records.acme.example/mcp");
    expect((await request(app).get(`/v1/drafts/${body.id}`).set(AS, publisher)).body.checks).toHaveLength(6);
  });

  it("schema: names each field the specification's schema refuses", async () => {
    const cad = newCad();
    delete (cad.scope as Record<string, unknown>).resourceTypeIds;
    const { body } = await create(cad);
    const res = await check(body.id);
    expect(res.body.passed).toBe(false);
    expect(results(res.body, "schema")).toContainEqual(expect.objectContaining({ passed: false, path: "/cad/scope/resourceTypeIds" }));
  });

  it("schema: requires a statement of what the authority does not cover", async () => {
    const cad = newCad();
    delete (cad.scope as Record<string, unknown>).limitations;
    const { body } = await create(cad);
    expect(results((await check(body.id)).body, "schema")).toContainEqual(expect.objectContaining({ path: "/cad/scope/limitations", message: "say what the authority does not cover" }));
  });

  it("identifier: fails when another authority took it since the draft started", async () => {
    const { body } = await create();
    await container.services.seed.importAuthority(seedContext, { cad: newCad() as never });
    expect(results((await check(body.id)).body, "identifier")).toEqual([expect.objectContaining({ passed: false, message: "is already registered: change that authority instead" })]);
  });

  it("namespace: fails until control of the namespace is proved", async () => {
    await db.namespace.update({ where: { name: "acme.example" }, data: { state: "pending", verifiedAt: null } });
    const { body } = await create();
    expect(results((await check(body.id)).body, "namespace")).toEqual([expect.objectContaining({ passed: false, message: "control of acme.example is not proved yet" })]);
  });

  it("endpoint: fails for an endpoint that does not answer, naming it", async () => {
    probe.silent.add("https://records.acme.example/mcp");
    const { body } = await create();
    expect(results((await check(body.id)).body, "endpoint")).toEqual([{ check: "endpoint", passed: false, path: "/cad/mcpEndpoints/0/uri", message: "No answer from this address." }]);
  });

  it("selector: fails for an endpoint another authority also lists, unless it says how to select this one", async () => {
    const shared = "https://context.globex.example/mcp";
    const { body } = await create(newCad({ mcpEndpoints: [{ ...(newCad().mcpEndpoints as Record<string, unknown>[])[0], uri: shared }] }));
    expect(results((await check(body.id)).body, "selector")).toEqual([
      expect.objectContaining({ passed: false, path: "/cad/mcpEndpoints/0/authoritySelector", message: "the endpoint is shared with urn:car:globex.example:data-governance: say how to select this authority" }),
    ]);
    const selected = newCad({ mcpEndpoints: [{ ...(newCad().mcpEndpoints as Record<string, unknown>[])[0], uri: shared, authoritySelector: { parameter: "X-Context-Authority", location: "header" } }] });
    await save(body.id, '"1"', selected);
    expect(results((await check(body.id)).body, "selector")).toEqual([{ check: "selector", passed: true }]);
  });

  it("overlap: fails for a domain another active authority in the namespace holds, passes in another namespace", async () => {
    const architecture = { id: "urn:car:domain:architecture", name: "Architecture", description: "Architecture decisions" };
    const { body } = await create(newCad({ domains: [architecture] }));
    expect(results((await check(body.id)).body, "overlap")).toEqual([
      expect.objectContaining({ passed: false, path: "/cad/domains/0/id", message: "urn:car:acme.example:architecture already holds this domain in acme.example" }),
    ]);
    const elsewhere = await create(newCad({ authorityId: "urn:car:globex.example:architecture", domains: [architecture] }), globexPublisher);
    expect(results((await check(elsewhere.body.id, globexPublisher)).body, "overlap")).toEqual([{ check: "overlap", passed: true }]);
  });

  it("overlap: a deprecated holder does not count, so its replacement can be drafted", async () => {
    // acme-security (deprecated) holds Security; the platform security authority (active) does too.
    const security = { id: "urn:car:domain:security", name: "Security", description: "Security policies" };
    await db.authority.update({ where: { authorityId: "urn:car:acme.example:platform-security" }, data: { registration: "deprecated" } });
    const { body } = await create(newCad({ domains: [security] }));
    expect(results((await check(body.id)).body, "overlap")).toEqual([{ check: "overlap", passed: true }]);
  });
});
