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
