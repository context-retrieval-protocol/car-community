import { describe, expect, it, vi } from "vitest";
import { changedFields } from "../../src/lib/cad-diff.js";
import { Caller } from "../../src/lib/caller.js";
import { Cursor } from "../../src/lib/cursor.js";
import type { AuthorityRow, VerificationRow } from "../../src/repositories/authority.repository.js";
import type { SettingsRepository, SettingsRow } from "../../src/repositories/settings.repository.js";
import { CadPresenter } from "../../src/services/authorities/cad-presenter.js";
import type { ServiceDependencies } from "../../src/services/base.service.js";
import { SettingsService } from "../../src/services/settings/settings.service.js";
import { Visibility, type VisibleThing } from "../../src/services/visibility.js";
import { signedIn } from "../support/fixtures.js";

describe("changedFields", () => {
  it("names the top-level fields that differ, including added and removed ones", () => {
    expect(changedFields({ name: "a", scope: { limitations: [] }, extra: 1 }, { name: "a", scope: { limitations: ["x"] }, documentation: [] })).toEqual([
      "documentation",
      "extra",
      "scope",
    ]);
    expect(changedFields({ a: [1, 2] }, { a: [1, 2] })).toEqual([]);
  });
});

describe("Cursor.queryKey", () => {
  it("does not depend on the order of keys", () => {
    expect(Cursor.queryKey({ a: 1, b: { c: 2, d: 3 } })).toBe(Cursor.queryKey({ b: { d: 3, c: 2 }, a: 1 }));
  });

  it("differs when the query differs", () => {
    expect(Cursor.queryKey({ domain: "a" })).not.toBe(Cursor.queryKey({ domain: "b" }));
  });
});

describe("Visibility.canSee (F17)", () => {
  const thing = (level: VisibleThing["visibilityLevel"], groups: string[] = []): VisibleThing => ({ namespace: "acme.example", visibilityLevel: level, visibilityGroups: groups });
  const see = (caller: Caller, t: VisibleThing) => Visibility.canSee(Visibility.scopeOf(caller), t);

  it.each([
    ["anonymous", Caller.anonymous(), [true, false, false]],
    ["a signed-in reader", signedIn("reader"), [true, true, false]],
    ["a member of the group", signedIn("reader", { groups: ["architects"] }), [true, true, true]],
    ["a publisher of the namespace", signedIn("publisher", { namespaces: ["acme.example"] }), [true, true, true]],
    ["a publisher of another namespace", signedIn("publisher", { namespaces: ["other.example"] }), [true, true, false]],
    ["a reviewer", signedIn("reviewer"), [true, true, true]],
  ] as const)("%s sees public, signed-in, group-only as %j", (_who, caller, expected) => {
    expect([see(caller, thing("public")), see(caller, thing("signed_in")), see(caller, thing("groups", ["architects"]))]).toEqual(expected);
  });

  it("shows the visibility setting only to publishers of the namespace and reviewers up", () => {
    expect(Visibility.seesSettings(Visibility.scopeOf(signedIn("reader")), thing("public"))).toBe(false);
    expect(Visibility.seesSettings(Visibility.scopeOf(signedIn("publisher", { namespaces: ["acme.example"] })), thing("public"))).toBe(true);
    expect(Visibility.seesSettings(Visibility.scopeOf(signedIn("administrator")), thing("public"))).toBe(true);
  });

  describe("within a reach", () => {
    const authority = (over: Partial<VisibleThing> = {}): VisibleThing => ({
      authorityId: "urn:car:acme.example:security",
      namespace: "acme.example",
      visibilityLevel: "public",
      visibilityGroups: [],
      cad: { domains: [{ id: "urn:car:domain:security" }] },
      ...over,
    });
    const within = (namespaces: string[], domains: string[], authorities: string[], caller = signedIn("administrator")) => caller.within({ namespaces, domains, authorities });

    it("sees an authority by its namespace, a domain of its CAD, or its identifier, and nothing else", () => {
      expect(see(within(["acme.example"], [], []), authority())).toBe(true);
      expect(see(within([], ["urn:car:domain:security"], []), authority())).toBe(true);
      expect(see(within([], [], ["urn:car:acme.example:security"]), authority())).toBe(true);
      expect(see(within(["globex.example"], ["urn:car:domain:data"], ["urn:car:acme.example:architecture"]), authority())).toBe(false);
      expect(see(within([], [], []), authority())).toBe(false);
    });

    it("is checked before the role and the authority's own visibility", () => {
      expect(see(within(["globex.example"], [], [], signedIn("reviewer")), authority())).toBe(false);
      expect(see(within(["acme.example"], [], [], signedIn("reader")), authority({ visibilityLevel: "groups", visibilityGroups: ["architects"] }))).toBe(false);
    });

    it("keeps out a thing that does not say its identifier or domains", () => {
      expect(see(within([], [], ["urn:car:acme.example:security"]), { namespace: "acme.example", visibilityLevel: "public", visibilityGroups: [] })).toBe(false);
      expect(see(within([], ["urn:car:domain:security"], []), authority({ cad: { domains: "urn:car:domain:security" } }))).toBe(false);
    });

    it("shows the visibility setting only within the namespaces of the reach", () => {
      expect(Visibility.seesSettings(Visibility.scopeOf(within([], [], ["urn:car:acme.example:security"])), authority())).toBe(false);
      expect(Visibility.seesSettings(Visibility.scopeOf(within(["acme.example"], [], [])), authority())).toBe(true);
    });
  });

  describe("seen whatever the level (alsoSeeing)", () => {
    const groupOnly: VisibleThing = { authorityId: "urn:car:globex.example:payments", namespace: "globex.example", visibilityLevel: "groups", visibilityGroups: ["payments-engineering"] };
    const nothing = { namespaces: [], domains: [], authorities: [] };

    it("is seen by anyone given it: anonymous, outside every reach, outside the groups", () => {
      expect(see(Caller.anonymous().alsoSeeing([groupOnly.authorityId!]), groupOnly)).toBe(true);
      expect(see(Caller.anonymous().within(nothing).alsoSeeing([groupOnly.authorityId!]), groupOnly)).toBe(true);
      expect(see(signedIn("reader").alsoSeeing([groupOnly.authorityId!]), groupOnly)).toBe(true);
    });

    it("gives nothing else: other authorities keep their rules, and the setting stays hidden", () => {
      const other: VisibleThing = { ...groupOnly, authorityId: "urn:car:globex.example:other" };
      expect(see(Caller.anonymous().within(nothing).alsoSeeing([groupOnly.authorityId!]), other)).toBe(false);
      expect(see(Caller.anonymous().alsoSeeing([groupOnly.authorityId!]), { namespace: "globex.example", visibilityLevel: "groups", visibilityGroups: [] })).toBe(false);
      expect(Visibility.seesSettings(Visibility.scopeOf(signedIn("reader").within(nothing).alsoSeeing([groupOnly.authorityId!])), groupOnly)).toBe(false);
    });
  });
});

describe("SettingsService", () => {
  const row: SettingsRow = { name: "R", operator: "O", contact: "C", reviewRequired: true, anonymousDiscovery: true, endpointChecks: true, auditRetentionYears: 7, allowedPrivateNetworks: [], updatedAt: new Date() };

  it("reads the settings again only after five seconds", async () => {
    const get = vi.fn(async () => row);
    let now = 0;
    const service = new SettingsService({} as ServiceDependencies, { get } as unknown as SettingsRepository, () => now);
    expect(await service.anonymousDiscoveryAllowed()).toBe(true);
    now = 4_999;
    await service.current();
    expect(get).toHaveBeenCalledTimes(1);
    now = 5_000;
    await service.current();
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe("CadPresenter", () => {
  const presenter = new CadPresenter("https://registry.test/");
  const verification = (over: Partial<VerificationRow> = {}): VerificationRow => ({
    id: "v",
    authorityRef: "r",
    claim: "authority-scope",
    basis: "Checked the charter",
    verifiedBy: "Registry operator",
    verifiedAt: new Date("2026-12-20T00:00:00.000Z"),
    expiresAt: null,
    cadVersion: 1,
    ...over,
  });
  const row = (over: Partial<AuthorityRow> = {}): AuthorityRow => ({
    ref: "r",
    authorityId: "urn:car:acme.example:a",
    namespace: "acme.example",
    registration: "active",
    operation: "available",
    statusReason: null,
    replacedBy: null,
    plannedWithdrawal: null,
    visibilityLevel: "public",
    visibilityGroups: [],
    currentVersion: 1,
    version: 1,
    cad: { name: "A", version: "999", status: "forged", verification: { state: "verified" }, mcpEndpoints: [{ endpointId: "e" }, { endpointId: "f" }] },
    originType: "direct",
    originRegistry: "https://registry.test",
    originRetrievedAt: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-21T00:00:00.000Z"),
    ...over,
  });

  it("writes the registry's fields over anything the stored CAD carries", () => {
    expect(presenter.cad(row(), [])).toMatchObject({
      version: "1",
      status: { registration: "active", operation: "available" },
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
      verification: { state: "not-verified" },
    });
  });

  it("publishes the status description, the replacement and the planned withdrawal under the registry's extensions", () => {
    const cad = presenter.cad(row({ statusReason: "Moved", replacedBy: "urn:car:acme.example:b", plannedWithdrawal: new Date("2027-03-01T00:00:00.000Z") }), []);
    expect(cad.status).toEqual({ registration: "active", operation: "available", statusDescription: "Moved" });
    expect(cad.extensions).toEqual({ "car:replacedBy": "urn:car:acme.example:b", "car:plannedWithdrawal": "2027-03-01" });
  });

  it("summarizes verification records as the specification's verification object", () => {
    const records = [
      verification({ expiresAt: new Date("2027-06-01T00:00:00.000Z") }),
      verification({ id: "w", claim: "endpoint-control", verifiedAt: new Date("2026-12-22T00:00:00.000Z"), expiresAt: new Date("2027-01-01T00:00:00.000Z") }),
    ];
    expect(presenter.verification(records)).toEqual({
      state: "verified",
      verifiedClaims: ["authority-scope", "endpoint-control"],
      verifierId: "Registry operator",
      verifiedAt: "2026-12-22T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
    });
    // Two verifiers: none is named. One claim without expiry: no common expiry.
    const mixed = presenter.verification([verification(), verification({ id: "w", verifiedBy: "Auditor", expiresAt: new Date("2027-01-01T00:00:00.000Z") })]);
    expect(mixed).not.toHaveProperty("verifierId");
    expect(mixed).not.toHaveProperty("expiresAt");
  });

  it("offers no endpoints for a withdrawn authority, and only those asked for otherwise", () => {
    expect(presenter.endpoints(row({ registration: "withdrawn" }))).toEqual([]);
    expect(presenter.endpoints(row(), ["f"])).toEqual([{ endpointId: "f" }]);
    expect(presenter.endpoints(row())).toHaveLength(2);
  });

  it("names this registry as the source, or the registry an aggregated record came from", () => {
    const at = new Date("2026-12-23T00:00:00.000Z");
    expect(presenter.provenance(row(), at)).toEqual({ sourceRegistry: "https://registry.test", retrievedAt: "2026-12-23T00:00:00.000Z" });
    const aggregated = row({ originType: "aggregated", originRegistry: "https://other.test", originRetrievedAt: new Date("2026-12-10T00:00:00.000Z") });
    expect(presenter.provenance(aggregated, at)).toEqual({ sourceRegistry: "https://other.test", retrievedAt: "2026-12-10T00:00:00.000Z" });
    expect(presenter.result(row(), [], at)).toMatchObject({ authorityId: "urn:car:acme.example:a", representation: "complete", sourceRegistry: "https://registry.test" });
  });
});
