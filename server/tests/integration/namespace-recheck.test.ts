import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Caller } from "../../src/lib/caller.js";
import type { RequestContext } from "../../src/lib/request-context.js";
import { silentLog } from "../support/fixtures.js";
import { testDb } from "../support/database.js";
import { AS, as, auditMark, RecordingMailer, resetRegistry, StubTxtResolver, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const dns = new StubTxtResolver();
const mailer = new RecordingMailer();
const container = testContainer(db, { txtResolver: dns, mailer, env: { ALERT_EMAILS: "ops@acme.example, admin@acme.example" } });
const app = testApp(container);
const admin = as({ role: "administrator", subject: "kc|admin" });
const job: RequestContext = { requestId: "test-recheck", caller: Caller.system("namespace-recheck"), log: silentLog };

/** A namespace proved through the API, with its record in the stub DNS. */
async function verified(name: string): Promise<string> {
  const added = await request(app).post("/v1/namespaces").set(AS, admin).send({ name });
  dns.records.set(added.body.record.name, [added.body.record.value]);
  expect((await request(app).post(`/v1/namespaces/${name}/check`).set(AS, admin)).body.state).toBe("verified");
  return added.body.record.name as string;
}
const stateOf = async (name: string) => (await db.namespace.findUniqueOrThrow({ where: { name } })).state;
// The audit log keeps every test's entries: count only this test's.
let since = new Date();
const alerts = (name: string) => db.auditEvent.findMany({ where: { action: "alert.namespace-failed", subject: name, at: { gte: since } } });

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  since = await auditMark(db);
  dns.records.clear();
  dns.asked.length = 0;
  mailer.sent.length = 0;
  mailer.failing = false;
});
afterAll(() => container.close());

describe("The daily namespace recheck (F18)", () => {
  it("keeps a namespace whose record is still there, and alerts no one", async () => {
    await verified("records.acme.example");
    expect(await container.services.namespaces.recheckVerified(job)).toEqual({ checked: 1, failed: [] });
    expect(await stateOf("records.acme.example")).toBe("verified");
    expect(mailer.sent).toEqual([]);
  });

  it("fails a namespace whose record is gone, and alerts administrators by audit event and email", async () => {
    const record = await verified("records.acme.example");
    dns.records.delete(record);
    expect(await container.services.namespaces.recheckVerified(job)).toEqual({ checked: 1, failed: ["records.acme.example"] });
    expect(await stateOf("records.acme.example")).toBe("failed");
    const [event] = await alerts("records.acme.example");
    expect(event).toMatchObject({ actor: "system:namespace-recheck", detail: { result: "missing" } });
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: ["ops@acme.example", "admin@acme.example"], subject: "Namespace records.acme.example failed its daily check" });
    expect(mailer.sent[0]?.text).toContain("https://registry.test/namespaces");
  });

  it("changes nothing and alerts no one when the lookup itself failed", async () => {
    const record = await verified("records.acme.example");
    dns.records.set(record, new Error("SERVFAIL"));
    expect(await container.services.namespaces.recheckVerified(job)).toEqual({ checked: 1, failed: [] });
    expect(await stateOf("records.acme.example")).toBe("verified");
    expect(await alerts("records.acme.example")).toEqual([]);
  });

  it("rechecks only verified namespaces", async () => {
    await request(app).post("/v1/namespaces").set(AS, admin).send({ name: "pending.acme.example" });
    expect(await container.services.namespaces.recheckVerified(job)).toEqual({ checked: 0, failed: [] });
    expect(dns.asked).toEqual([]);
  });

  it("keeps the alert's record when the email cannot be sent", async () => {
    const record = await verified("records.acme.example");
    dns.records.delete(record);
    mailer.failing = true;
    expect((await container.services.namespaces.recheckVerified(job)).failed).toEqual(["records.acme.example"]);
    expect(await alerts("records.acme.example")).toHaveLength(1);
  });
});
