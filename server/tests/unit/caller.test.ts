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
