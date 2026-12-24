import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedContext, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);

const NEW_ID = "urn:car:acme.example:records-retention";
const CHANGED_ID = "urn:car:acme.example:architecture";
const publisher = as({ role: "publisher", subject: "kc|pat", name: "Pat Lee", namespaces: ["acme.example"] });
const otherPublisher = as({ role: "publisher", subject: "kc|sam", namespaces: ["acme.example"] });
const reviewer = as({ role: "reviewer", subject: "kc|rev" });
const administrator = as({ role: "administrator", subject: "kc|ada" });

const example = (id: string) => structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === id)!.cad) as Record<string, unknown>;

/** A complete CAD for a new authority under acme.example, built from an example so it passes every check. */
function newCad(over: Record<string, unknown> = {}): Record<string, unknown> {
  const base = example(CHANGED_ID);
  return {
    ...base,
    authorityId: NEW_ID,
    name: "Records Retention Authority",
    domains: [{ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality" }],
    mcpEndpoints: [{ ...(base.mcpEndpoints as Record<string, unknown>[])[0], uri: "https://records.acme.example/mcp" }],
    ...over,
  };
}

async function draftOf(cad: Record<string, unknown>, caller = publisher): Promise<{ id: string; etag: string }> {
  const res = await request(app).post("/v1/drafts").set(AS, caller).send({ cad, visibility: { level: "public" } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { id: res.body.id, etag: res.headers.etag as string };
}
const submit = (id: string, etag: string, caller = publisher) => request(app).post(`/v1/drafts/${id}/submit`).set(AS, caller).set("If-Match", etag);
const approve = (id: string, etag: string, caller = reviewer, body: Record<string, unknown> = {}) =>
  request(app).post(`/v1/drafts/${id}/approve`).set(AS, caller).set("If-Match", etag).send(body);
const giveBack = (id: string, etag: string, body: Record<string, unknown>, caller = reviewer) =>
  request(app).post(`/v1/drafts/${id}/return`).set(AS, caller).set("If-Match", etag).send(body);
const enc = encodeURIComponent;

/** A draft submitted by the publisher, waiting for review. */
async function submitted(cad: Record<string, unknown> = newCad(), caller = publisher): Promise<{ id: string; etag: string }> {
  const draft = await draftOf(cad, caller);
  const res = await submit(draft.id, draft.etag, caller);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { id: draft.id, etag: res.headers.etag as string };
}

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ where: { name: { in: ["acme.example", "globex.example"] } }, data: { state: "verified", verifiedAt: new Date() } });
  probe.silent.clear();
});
afterAll(() => container.close());

describe("Submitting a draft (F9, F13)", () => {
  it("sends a draft that passes every check for review, with a new ETag", async () => {
    const draft = await draftOf(newCad());
    const res = await submit(draft.id, draft.etag);
    expectContract(res, "submitDraft", 200);
    expect(res.body).toMatchObject({ state: "in_review", submittedBy: "kc|pat", submittedByName: "Pat Lee" });
    expect(res.body.checks.every((c: { passed: boolean }) => c.passed)).toBe(true);
    expect(res.headers.etag as string).not.toBe(draft.etag);
    expect(await db.auditEvent.count({ where: { action: "draft.submitted", detail: { path: ["draftId"], equals: draft.id } } })).toBe(1);
    // Nothing is published until a reviewer approves it.
    expect((await request(app).get(`/v1/authorities/${enc(NEW_ID)}`).set(AS, publisher)).status).toBe(404);
  });

  it("refuses a draft that fails a check, with every failure, and keeps the results with the draft", async () => {
    probe.silent.add("https://records.acme.example/mcp");
    const draft = await draftOf(newCad());
    const res = await submit(draft.id, draft.etag);
    expectContract(res, "submitDraft", 422);
    expect(res.body).toMatchObject({ code: "checks-failed", errors: [{ check: "endpoint", passed: false }] });
    const kept = await request(app).get(`/v1/drafts/${draft.id}`).set(AS, publisher);
    expect(kept.body.state).toBe("draft");
    expect(kept.body.checks.filter((c: { passed: boolean }) => !c.passed)).toMatchObject([{ check: "endpoint" }]);
  });

  it("needs the ETag of the draft as read: 400 without one, 412 when it changed since", async () => {
    const draft = await draftOf(newCad());
    expectContract(await request(app).post(`/v1/drafts/${draft.id}/submit`).set(AS, publisher), "submitDraft", 400);
    const stale = await submit(draft.id, '"99"');
    expectContract(stale, "submitDraft", 412);
    expect(stale.body.carCode).toBe("version-conflict");
  });

  it("refuses a second submission while the draft is in review, and saving it", async () => {
    const { id, etag } = await submitted();
    expectContract(await submit(id, etag), "submitDraft", 409);
    const save = await request(app).put(`/v1/drafts/${id}`).set(AS, publisher).set("If-Match", etag).send({ cad: newCad(), visibility: { level: "public" } });
    expect(save.body).toMatchObject({ status: 409, code: "draft-not-editable" });
  });

  it("refuses a change that changes nothing in the published version", async () => {
    const current = await db.authority.findUniqueOrThrow({ where: { authorityId: CHANGED_ID }, select: { visibilityLevel: true } });
    const res = await request(app).post("/v1/drafts").set(AS, publisher).send({ cad: example(CHANGED_ID), visibility: { level: current.visibilityLevel === "signed_in" ? "signed-in" : current.visibilityLevel } });
    const sent = await submit(res.body.id, res.headers.etag as string);
    expectContract(sent, "submitDraft", 409);
    expect(sent.body.code).toBe("no-change");
  });

  it("does not let a publisher submit a draft under another namespace (F24)", async () => {
    const draft = await draftOf(newCad());
    const globex = as({ role: "publisher", namespaces: ["globex.example"] });
    expectContract(await submit(draft.id, draft.etag, globex), "submitDraft", 404);
  });
});

describe("The review queue", () => {
  it("lists submissions oldest first", async () => {
    const first = await submitted(newCad({ authorityId: "urn:car:acme.example:first" }));
    const second = await submitted(newCad({ authorityId: "urn:car:acme.example:second" }));
    // Newest change first would put the second one first.
    const queue = await request(app).get("/v1/drafts").query({ state: "in_review" }).set(AS, reviewer);
    expectContract(queue, "listDrafts", 200);
    expect(queue.body.items.map((d: { id: string }) => d.id)).toEqual([first.id, second.id]);
    const page = await request(app).get("/v1/drafts").query({ state: "in_review", limit: 1 }).set(AS, reviewer);
    const next = await request(app).get("/v1/drafts").query({ state: "in_review", limit: 1, cursor: page.body.nextCursor }).set(AS, reviewer);
    expect([...page.body.items, ...next.body.items].map((d: { id: string }) => d.id)).toEqual([first.id, second.id]);
  });
});

describe("Returning a submission (F13)", () => {
  it("returns it to the publisher with a note, who can change it and submit again", async () => {
    const { id, etag } = await submitted();
    const res = await giveBack(id, etag, { note: "Say what the authority does not cover." });
    expectContract(res, "returnDraft", 200);
    expect(res.body).toMatchObject({ state: "returned", reviewNote: "Say what the authority does not cover." });
    expect(await db.auditEvent.count({ where: { action: "draft.returned", detail: { path: ["draftId"], equals: id } } })).toBe(1);

    const saved = await request(app).put(`/v1/drafts/${id}`).set(AS, publisher).set("If-Match", res.headers.etag as string).send({ cad: newCad({ description: "Revised." }), visibility: { level: "public" } });
    expect(saved.status).toBe(200);
    const again = await submit(id, saved.headers.etag as string);
    expect(again.body.state).toBe("in_review");
    expect(again.body.reviewNote).toBeUndefined();
  });

  it("needs a note", async () => {
    const { id, etag } = await submitted();
    expectContract(await giveBack(id, etag, {}), "returnDraft", 400);
    expectContract(await giveBack(id, etag, { note: "" }), "returnDraft", 400);
  });

  it("is for reviewers only, and only for a draft waiting for review", async () => {
    const { id, etag } = await submitted();
    expectContract(await giveBack(id, etag, { note: "x" }, publisher), "returnDraft", 403);
    const draft = await draftOf(newCad({ authorityId: "urn:car:acme.example:other" }));
    const res = await giveBack(draft.id, draft.etag, { note: "x" });
    expectContract(res, "returnDraft", 409);
    expect(res.body.code).toBe("not-in-review");
  });
});

describe("Approving a submission (F13, F14)", () => {
  it("publishes a new authority as version 1, recorded as published by its submitter", async () => {
    const { id, etag } = await submitted();
    const res = await approve(id, etag, reviewer, { note: "Looks right." });
    expectContract(res, "approveDraft", 200);
    expect(res.body).toMatchObject({ authorityId: NEW_ID, version: "1", status: { registration: "active" } });
    const published = await request(app).get(`/v1/authorities/${enc(NEW_ID)}`);
    expect(published.status).toBe(200);
    expect(published.body.cad.name).toBe("Records Retention Authority");
    const versions = await request(app).get(`/v1/authorities/${enc(NEW_ID)}/versions`);
    // Published by its submitter, under the name they had when they submitted (decision 19).
    expect(versions.body.items).toMatchObject([{ version: "1", publishedBy: "kc|pat", publishedByName: "Pat Lee" }]);
    const draft = await request(app).get(`/v1/drafts/${id}`).set(AS, reviewer);
    expect(draft.body).toMatchObject({ state: "published", reviewNote: "Looks right." });
    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "authority.published", detail: { path: ["draftId"], equals: id } } });
    expect(audit.detail).toMatchObject({ draftId: id, version: 1, approvedBy: "kc|rev" });
  });

  it("publishes a change as the next version and leaves the earlier one unchanged", async () => {
    const firstVersion = () => db.authorityVersion.findFirstOrThrow({ where: { version: 1, authority: { authorityId: CHANGED_ID } }, select: { cad: true, publishedAt: true, publishedBy: true } });
    const before = await firstVersion();
    const { id, etag } = await submitted({ ...example(CHANGED_ID), description: "Revised." });
    const res = await approve(id, etag);
    expectContract(res, "approveDraft", 200);
    expect(res.body).toMatchObject({ version: "2", description: "Revised." });
    expect(await firstVersion()).toEqual(before);
    expect((await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}`).query({ version: "1" })).body.cad).toMatchObject({ version: "1", description: before.cad && (before.cad as { description: string }).description });
    const versions = await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}/versions`);
    expect(versions.body.items).toMatchObject([{ version: "2", changedFields: ["description"] }, { version: "1" }]);
    // A further change starts a new draft: the published one is closed.
    const next = await request(app).post("/v1/drafts").set(AS, publisher).send({ cad: { ...example(CHANGED_ID), description: "Again." }, visibility: { level: "public" } });
    expect(next.body).toMatchObject({ baseVersion: "2", changes: [{ path: "/description", before: "Revised.", after: "Again." }] });
  });

  it("lists one authority's drafts: its open draft and those published before", async () => {
    const { id, etag } = await submitted({ ...example(CHANGED_ID), description: "Revised." });
    await approve(id, etag);
    const open = await draftOf({ ...example(CHANGED_ID), description: "Again." });
    await draftOf(newCad());
    const res = await request(app).get("/v1/drafts").query({ authorityId: CHANGED_ID }).set(AS, publisher);
    expectContract(res, "listDrafts", 200);
    expect(res.body.items.map((d: { id: string; state: string }) => [d.id, d.state])).toEqual([[open.id, "draft"], [id, "published"]]);
    expect(res.body.total).toBe(2);
    const hidden = await request(app).get("/v1/drafts").query({ authorityId: CHANGED_ID }).set(AS, as({ role: "publisher", namespaces: ["globex.example"] }));
    expect(hidden.body.items).toEqual([]);
  });

  it("publishes a change of visibility alone without a new version", async () => {
    const draft = await request(app).post("/v1/drafts").set(AS, publisher).send({ cad: example(CHANGED_ID), visibility: { level: "groups", groups: ["car-legal"] } });
    const sent = await submit(draft.body.id, draft.headers.etag as string);
    expectContract(await approve(draft.body.id, sent.headers.etag as string), "approveDraft", 200);
    const read = await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}`).set(AS, publisher);
    expect(read.body.visibility).toEqual({ level: "groups", groups: ["car-legal"] });
    expect(read.body.cad.version).toBe("1");
  });

  it("never lets anyone approve their own submission", async () => {
    const { id, etag } = await submitted(newCad(), administrator);
    const res = await approve(id, etag, administrator);
    expectContract(res, "approveDraft", 403);
    expect(res.body.code).toBe("own-submission");
    expectContract(await approve(id, etag, reviewer), "approveDraft", 200);
  });

  it("is for reviewers only, and only for a draft waiting for review", async () => {
    const { id, etag } = await submitted();
    expectContract(await approve(id, etag, otherPublisher), "approveDraft", 403);
    const draft = await draftOf(newCad({ authorityId: "urn:car:acme.example:other" }));
    expect((await approve(draft.id, draft.etag)).body).toMatchObject({ status: 409, code: "not-in-review" });
  });

  it("needs the ETag as read, so two reviewers cannot both act on one submission", async () => {
    const { id, etag } = await submitted();
    expectContract(await giveBack(id, etag, { note: "First." }), "returnDraft", 200);
    // The second reviewer read the same submission before it was returned.
    const late = await approve(id, etag);
    expectContract(late, "approveDraft", 409);
    expectContract(await approve(id, '"99"'), "approveDraft", 409);
    const resent = await submit(id, (await request(app).get(`/v1/drafts/${id}`).set(AS, publisher)).headers.etag as string);
    expectContract(await approve(id, '"1"'), "approveDraft", 412);
    expectContract(await approve(id, resent.headers.etag as string), "approveDraft", 200);
  });

  it("runs the checks again, and refuses while one fails", async () => {
    const { id, etag } = await submitted();
    probe.silent.add("https://records.acme.example/mcp");
    const res = await approve(id, etag);
    expectContract(res, "approveDraft", 422);
    expect(res.body.errors).toMatchObject([{ check: "endpoint" }]);
    expect((await request(app).get(`/v1/drafts/${id}`).set(AS, reviewer)).body.state).toBe("in_review");
  });

  it("refuses when another version was published after the draft started", async () => {
    const { id, etag } = await submitted({ ...example(CHANGED_ID), description: "Revised." });
    await container.services.seed.importAuthority(seedContext, { cad: { ...example(CHANGED_ID), name: "Renamed" } as never });
    const res = await approve(id, etag);
    expectContract(res, "approveDraft", 409);
    expect(res.body.code).toBe("base-changed");
    expect((await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}`)).body.cad.name).toBe("Renamed");
  });
});

describe("What a version changed (F14)", () => {
  it("lists the fields a version changed against the one before it, field by field", async () => {
    const scope = example(CHANGED_ID).scope as Record<string, unknown>;
    const { id, etag } = await submitted({ ...example(CHANGED_ID), scope: { ...scope, limitations: ["Contract terms."] } });
    await approve(id, etag);
    const res = await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}/versions/2/changes`);
    expectContract(res, "getVersionChanges", 200);
    expect(res.body).toEqual({ version: "2", previousVersion: "1", changes: [{ path: "/scope/limitations", before: scope.limitations, after: ["Contract terms."] }] });
  });

  it("compares each version with the one just before it", async () => {
    for (const description of ["Second.", "Third."]) {
      const { id, etag } = await submitted({ ...example(CHANGED_ID), description });
      await approve(id, etag);
    }
    const res = await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}/versions/3/changes`);
    expect(res.body).toEqual({ version: "3", previousVersion: "2", changes: [{ path: "/description", before: "Second.", after: "Third." }] });
  });

  it("answers the first version with no changes, and an unpublished or hidden version as not found", async () => {
    const first = await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}/versions/1/changes`);
    expectContract(first, "getVersionChanges", 200);
    expect(first.body).toEqual({ version: "1", changes: [] });
    expectContract(await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}/versions/2/changes`), "getVersionChanges", 404);
    expectContract(await request(app).get(`/v1/authorities/${enc(CHANGED_ID)}/versions/0/changes`), "getVersionChanges", 400);
    expectContract(await request(app).get(`/v1/authorities/${enc("urn:car:acme.example:missing")}/versions/1/changes`), "getVersionChanges", 404);
  });
});

describe("With review off (F26)", () => {
  const reviewOff = testContainer(db, { endpointProbe: probe });
  const offApp = testApp(reviewOff);
  afterAll(() => reviewOff.close());
  beforeEach(() => db.settings.update({ where: { id: 1 }, data: { reviewRequired: false } }));

  it("publishes a draft that passes every check on submission", async () => {
    const draft = await draftOf(newCad());
    const res = await request(offApp).post(`/v1/drafts/${draft.id}/submit`).set(AS, publisher).set("If-Match", draft.etag);
    expectContract(res, "submitDraft", 200);
    expect(res.body.state).toBe("published");
    const versions = await request(offApp).get(`/v1/authorities/${enc(NEW_ID)}/versions`);
    expect(versions.body.items).toMatchObject([{ version: "1", publishedBy: "kc|pat", publishedByName: "Pat Lee" }]);
    expect(await db.auditEvent.count({ where: { action: "authority.published", detail: { path: ["draftId"], equals: draft.id } } })).toBe(1);
  });

  it("still refuses a draft that fails a check", async () => {
    probe.silent.add("https://records.acme.example/mcp");
    const draft = await draftOf(newCad());
    expectContract(await request(offApp).post(`/v1/drafts/${draft.id}/submit`).set(AS, publisher).set("If-Match", draft.etag), "submitDraft", 422);
    expect((await request(offApp).get(`/v1/authorities/${enc(NEW_ID)}`)).status).toBe(404);
  });
});
