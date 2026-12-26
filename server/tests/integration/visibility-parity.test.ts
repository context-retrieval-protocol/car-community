import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Caller } from "../../src/lib/caller.js";
import { AuthorityRepository } from "../../src/repositories/authority.repository.js";
import { Visibility } from "../../src/services/visibility.js";
import { testDb } from "../support/database.js";
import { signedIn } from "../support/fixtures.js";
import { Caller as CallerClass } from "../../src/lib/caller.js";
import { resetRegistry, seedExamples, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const repository = new AuthorityRepository(db);

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
});
afterAll(() => container.close());

const callers: [string, Caller][] = [
  ["anonymous", CallerClass.anonymous()],
  ["reader", signedIn("reader")],
  ["reader in payments-engineering", signedIn("reader", { groups: ["payments-engineering"] })],
  ["publisher of globex.example", signedIn("publisher", { namespaces: ["globex.example"] })],
  ["reviewer", signedIn("reviewer")],
  ["administrator", signedIn("administrator")],
  // A host's API clients: a reach limits them, whatever their role and the authority's visibility.
  ["reader within globex.example", signedIn("reader").within({ namespaces: ["globex.example"], domains: [], authorities: [] })],
  ["reviewer within the security domain", signedIn("reviewer").within({ namespaces: [], domains: ["urn:car:domain:security"], authorities: [] })],
  ["administrator within one named authority", signedIn("administrator").within({ namespaces: [], domains: [], authorities: ["urn:car:globex.example:payments"] })],
  ["reader in payments-engineering within payments and acme", signedIn("reader", { groups: ["payments-engineering"] }).within({ namespaces: ["acme.example"], domains: ["urn:car:domain:payments"], authorities: [] })],
  ["reviewer within nothing", signedIn("reviewer").within({ namespaces: [], domains: [], authorities: [] })],
  // Authorities a host lets everyone find: seen whatever the reach, the role or their own visibility.
  ["anonymous within nothing, seeing a group-only authority", CallerClass.anonymous().within({ namespaces: [], domains: [], authorities: [] }).alsoSeeing(["urn:car:globex.example:payments"])],
  ["reader seeing a group-only and a signed-in authority", signedIn("reader").alsoSeeing(["urn:car:globex.example:payments", "urn:car:acme.example:platform-security"])],
  ["reader within the security domain, seeing a group-only authority", signedIn("reader").within({ namespaces: [], domains: ["urn:car:domain:security"], authorities: [] }).alsoSeeing(["urn:car:globex.example:payments"])],
];

describe("Visibility: the SQL filter and the in-code rule agree", () => {
  it.each(callers)("for %s", async (_name, caller) => {
    const scope = Visibility.scopeOf(caller);
    const registration = ["active", "deprecated", "withdrawn"] as const;
    const everything = await repository.search({ registration: [...registration] }, Visibility.scopeOf(signedIn("administrator")), "name", 100);
    const expected = everything.filter((row) => Visibility.canSee(scope, row)).map((r) => r.authorityId);
    const actual = (await repository.search({ registration: [...registration] }, scope, "name", 100)).map((r) => r.authorityId);
    expect(actual).toEqual(expected);
  });
});
