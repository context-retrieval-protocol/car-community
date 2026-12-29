import { describe, expect, it } from "vitest";
import { Caller } from "../../src/lib/caller.js";
import { signedIn } from "../support/fixtures.js";

describe("Caller", () => {
  it("is anonymous by default and holds no role", () => {
    const caller = Caller.anonymous();
    expect(caller.isAnonymous).toBe(true);
    expect(caller.actor).toBe("anonymous");
    expect(caller.hasRole("reader")).toBe(false);
  });

  it("is shown by name, else email, else subject (decision 19)", () => {
    expect(Caller.signedIn({ subject: "s1", name: "Pat Lee", email: "pat@acme.example", groups: [] }, []).displayName).toBe("Pat Lee");
    expect(Caller.signedIn({ subject: "s1", email: "pat@acme.example", groups: [] }, []).displayName).toBe("pat@acme.example");
    expect(Caller.signedIn({ subject: "s1", groups: [] }, []).displayName).toBe("s1");
    expect(Caller.anonymous().displayName).toBe("anonymous");
  });

  it("orders roles: each includes the ones before it", () => {
    const reviewer = signedIn("reviewer");
    expect(reviewer.hasRole("reader")).toBe(true);
    expect(reviewer.hasRole("publisher")).toBe(true);
    expect(reviewer.hasRole("reviewer")).toBe(true);
    expect(reviewer.hasRole("administrator")).toBe(false);
  });

  it("takes the highest of several roles", () => {
    const caller = Caller.signedIn({ subject: "s", groups: [] }, ["reader", "administrator", "publisher"]);
    expect(caller.highestRole).toBe("administrator");
  });

  it("limits publishing to assigned namespaces, except for administrators", () => {
    expect(signedIn("publisher", { namespaces: ["acme.example"] }).mayPublishUnder("acme.example")).toBe(true);
    expect(signedIn("publisher", { namespaces: ["acme.example"] }).mayPublishUnder("other.example")).toBe(false);
    expect(signedIn("administrator").mayPublishUnder("other.example")).toBe(true);
  });

  it("records the identity provider's subject as the actor", () => {
    expect(signedIn("reader", { subject: "kc|42" }).actor).toBe("kc|42");
  });
});

describe("Caller within a reach (a host's API client)", () => {
  const reach = { namespaces: ["acme.example"], domains: ["urn:car:domain:data"], authorities: ["urn:car:globex.example:payments"] };

  it("has no reach unless one is given, and keeps it when its role is capped", () => {
    expect(signedIn("reviewer").reach).toBeUndefined();
    const within = signedIn("reviewer").within(reach);
    expect(within.reach).toEqual(reach);
    expect(within.limitedTo("reader").reach).toEqual(reach);
    expect(within.limitedTo("reader").hasRole("reviewer")).toBe(false);
  });

  it("publishes only under a namespace both granted and in its reach, administrators included", () => {
    const publisher = signedIn("publisher", { namespaces: ["acme.example", "globex.example"] }).within(reach);
    expect(publisher.mayPublishUnder("acme.example")).toBe(true);
    expect(publisher.mayPublishUnder("globex.example")).toBe(false);
    expect(signedIn("administrator").within(reach).mayPublishUnder("initech.example")).toBe(false);
    expect(signedIn("administrator").within(reach).mayPublishUnder("acme.example")).toBe(true);
  });

  it("reviews only under the namespaces in its reach", () => {
    expect(signedIn("reviewer").mayReviewUnder("initech.example")).toBe(true);
    expect(signedIn("reviewer").within(reach).mayReviewUnder("initech.example")).toBe(false);
    expect(signedIn("reviewer").within(reach).mayReviewUnder("acme.example")).toBe(true);
    expect(signedIn("publisher").within(reach).mayReviewUnder("acme.example")).toBe(false);
  });

  it("lists the namespaces of its reach, no more than it would without one", () => {
    expect(signedIn("reviewer").listedNamespaces()).toBeUndefined();
    expect(signedIn("reviewer").within(reach).listedNamespaces()).toEqual(["acme.example"]);
    expect(signedIn("publisher", { namespaces: ["globex.example"] }).within(reach).listedNamespaces()).toEqual([]);
    expect(signedIn("publisher", { namespaces: ["acme.example", "globex.example"] }).listedNamespaces()).toEqual(["acme.example", "globex.example"]);
  });

  it("keeps what it also sees through a reach and a capped role, and adds to it", () => {
    const sees = signedIn("reviewer").alsoSeeing(["urn:car:a.example:one"]);
    expect(sees.within({ namespaces: [], domains: [], authorities: [] }).alwaysSees).toEqual(["urn:car:a.example:one"]);
    expect(sees.limitedTo("reader").alwaysSees).toEqual(["urn:car:a.example:one"]);
    expect(sees.alsoSeeing(["urn:car:a.example:one", "urn:car:a.example:two"]).alwaysSees).toEqual(["urn:car:a.example:one", "urn:car:a.example:two"]);
    expect(signedIn("reader").alwaysSees).toBeUndefined();
  });

  it("gains no right to publish or review from what it also sees", () => {
    const sees = signedIn("reader").within({ namespaces: [], domains: [], authorities: [] }).alsoSeeing(["urn:car:acme.example:security"]);
    expect(sees.mayPublishUnder("acme.example")).toBe(false);
    expect(sees.mayReviewUnder("acme.example")).toBe(false);
    expect(sees.listedNamespaces()).toEqual([]);
  });

  it("is a copy: changing the given lists later changes nothing", () => {
    const namespaces = ["acme.example"];
    const within = signedIn("reader").within({ namespaces, domains: [], authorities: [] });
    namespaces.push("globex.example");
    expect(within.reach?.namespaces).toEqual(["acme.example"]);
  });
});

describe("Caller barred from namespaces (held for someone else)", () => {
  it("publishes under none of them, administrators included, and under the rest as before", () => {
    const admin = signedIn("administrator").notPublishingUnder(["rkito.com"]);
    expect(admin.mayPublishUnder("rkito.com")).toBe(false);
    expect(admin.mayPublishUnder("acme.example")).toBe(true);
    const publisher = signedIn("publisher", { namespaces: ["rkito.com", "acme.example"] }).notPublishingUnder(["rkito.com"]);
    expect(publisher.mayPublishUnder("rkito.com")).toBe(false);
    expect(publisher.mayPublishUnder("acme.example")).toBe(true);
  });

  it("still reviews and reads there", () => {
    const reviewer = signedIn("reviewer").notPublishingUnder(["rkito.com"]);
    expect(reviewer.mayReviewUnder("rkito.com")).toBe(true);
    expect(reviewer.listedNamespaces()).toBeUndefined();
  });

  it("keeps the bar through a reach, a capped role and what it also sees, and adds to it", () => {
    const barred = signedIn("administrator").notPublishingUnder(["rkito.com"]);
    expect(barred.within({ namespaces: ["rkito.com"], domains: [], authorities: [] }).mayPublishUnder("rkito.com")).toBe(false);
    expect(barred.limitedTo("publisher").barredNamespaces).toEqual(["rkito.com"]);
    expect(barred.alsoSeeing(["urn:car:rkito.com:o1-steering"]).mayPublishUnder("rkito.com")).toBe(false);
    expect(barred.notPublishingUnder(["rkito.com", "other.example"]).barredNamespaces).toEqual(["rkito.com", "other.example"]);
    expect(signedIn("administrator").notPublishingUnder([]).barredNamespaces).toBeUndefined();
  });
});

describe("Caller limited to some names under a namespace (a provider's names for one organization)", () => {
  const ids = ["urn:car:rkito.com:o42-steering", "urn:car:rkito.com:o42-architecture"];

  it("publishes those names there, and no other name there", () => {
    const client = signedIn("publisher", { namespaces: ["rkito.com"] }).onlyNamesUnder("rkito.com", ids);
    expect(client.mayPublish("urn:car:rkito.com:o42-steering")).toBe(true);
    expect(client.mayPublish("urn:car:rkito.com:o43-steering")).toBe(false);
    expect(client.mayPublishUnder("rkito.com")).toBe(true);
  });

  it("is limited nowhere else, and gains nothing it lacked", () => {
    const admin = signedIn("administrator").onlyNamesUnder("rkito.com", ids);
    expect(admin.mayPublish("urn:car:acme.example:anything")).toBe(true);
    expect(signedIn("reader").onlyNamesUnder("rkito.com", ids).mayPublish("urn:car:rkito.com:o42-steering")).toBe(false);
    expect(admin.notPublishingUnder(["rkito.com"]).mayPublish("urn:car:rkito.com:o42-steering")).toBe(false);
  });

  it("keeps the limit through a reach, a capped role and what it also sees", () => {
    const client = signedIn("publisher", { namespaces: ["rkito.com"] }).onlyNamesUnder("rkito.com", ids);
    const kept = client.within({ namespaces: ["rkito.com"], domains: [], authorities: [] }).limitedTo("publisher").alsoSeeing(["x"]);
    expect(kept.mayPublish("urn:car:rkito.com:o42-steering")).toBe(true);
    expect(kept.mayPublish("urn:car:rkito.com:o43-steering")).toBe(false);
  });
});

describe("Caller limited to prefixes under a namespace (CAR 9.4)", () => {
  const client = signedIn("publisher", { namespaces: ["rkito.com"] }).onlyNamesUnder("rkito.com", ["urn:car:rkito.com:o42-steering"], ["urn:car:rkito.com:o42-"]);

  it("publishes a name that begins with a prefix and is longer than it, besides the names given", () => {
    expect(client.mayPublish("urn:car:rkito.com:o42-code")).toBe(true);
    expect(client.mayPublish("urn:car:rkito.com:o42-steering")).toBe(true);
  });

  it("compares exactly: no other organization, no case folding, not the prefix itself", () => {
    expect(client.mayPublish("urn:car:rkito.com:o43-code")).toBe(false);
    expect(client.mayPublish("urn:car:rkito.com:O42-code")).toBe(false);
    expect(client.mayPublish("urn:car:rkito.com:o42-")).toBe(false);
    expect(client.mayPublish("urn:car:rkito.com:o420-code")).toBe(false);
  });

  it("compares a prefix with upper case and _ in its organization id exactly too", () => {
    const mixed = signedIn("publisher", { namespaces: ["rkito.com"] }).onlyNamesUnder("rkito.com", [], ["urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx_A-"]);
    expect(mixed.mayPublish("urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx_A-steering")).toBe(true);
    expect(mixed.mayPublish("urn:car:rkito.com:7dff8o6mc0sy4-tmozjyx_a-steering")).toBe(false);
    expect(mixed.mayPublish("urn:car:rkito.com:7DFF8O6MC0SY4-TMOZJYX_A-steering")).toBe(false);
    expect(mixed.mayPublish("urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx-A-steering")).toBe(false);
  });

  it("keeps the prefixes through a reach, a capped role, a bar and a declaration", () => {
    const kept = client
      .within({ namespaces: ["rkito.com"], domains: [], authorities: [] })
      .limitedTo("publisher")
      .alsoSeeing(["x"])
      .notPublishingUnder(["other.example"])
      .declaring({ providerId: "https://rkito.com", organizationId: "urn:car:provider:rkito.com:org:o42" });
    expect(kept.mayPublish("urn:car:rkito.com:o42-code")).toBe(true);
    expect(kept.mayPublish("urn:car:rkito.com:o43-code")).toBe(false);
  });
});

describe("Caller declaring for a CA Provider (CAR 0.12, sections 8.5 and 9.5)", () => {
  const rule = { providerId: "https://provider.example", organizationId: "urn:car:provider:provider.example:org:o42" };

  it("asks every CAD to name the provider, and a named organization to be the one served", () => {
    const client = signedIn("publisher", { namespaces: ["provider.example"] }).declaring(rule);
    expect(client.declarationProblems({})).toEqual([["/cad/provider/providerId", `must be ${rule.providerId}`]]);
    expect(client.declarationProblems({ provider: { providerId: rule.providerId } })).toEqual([]);
    expect(client.declarationProblems({ provider: { providerId: rule.providerId }, organization: { organizationId: "urn:x:other" } })).toEqual([
      ["/cad/organization/organizationId", `must be ${rule.organizationId}`],
    ]);
    expect(client.declarationProblems({ provider: { providerId: rule.providerId }, organization: { organizationId: rule.organizationId } })).toEqual([]);
  });

  it("asks nothing of a caller without the rule, and keeps the rule through a reach, a capped role, a bar and names", () => {
    expect(signedIn("administrator").declarationProblems({})).toEqual([]);
    const kept = signedIn("publisher", { namespaces: ["provider.example"] })
      .declaring(rule)
      .within({ namespaces: ["provider.example"], domains: [], authorities: [] })
      .limitedTo("publisher")
      .alsoSeeing(["x"])
      .notPublishingUnder(["other.example"])
      .onlyNamesUnder("provider.example", ["urn:car:provider.example:o42-steering"]);
    expect(kept.declares).toEqual(rule);
  });
});
