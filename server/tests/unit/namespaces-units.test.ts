import { Resolver } from "node:dns/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DnsTxtResolver } from "../../src/lib/dns/txt-resolver.js";
import { NamespaceChallenge } from "../../src/services/namespaces/namespace-challenge.js";

const dnsError = (code: string) => Object.assign(new Error(code), { code });

describe("NamespaceChallenge", () => {
  it("puts a random value at _car.<namespace>, as the portal shows it", () => {
    const one = NamespaceChallenge.for("acme.example");
    expect(one.name).toBe("_car.acme.example");
    expect(one.value).toMatch(/^car-verify=[A-Za-z0-9_-]{16}$/);
    expect(NamespaceChallenge.for("acme.example").value).not.toBe(one.value);
  });
});

describe("DnsTxtResolver", () => {
  afterEach(() => vi.restoreAllMocks());

  it("joins the strings of each record", async () => {
    vi.spyOn(Resolver.prototype, "resolveTxt").mockResolvedValue([["car-verify=", "abc"], ["v=spf1 -all"]]);
    expect(await new DnsTxtResolver().txt("_car.acme.example")).toEqual(["car-verify=abc", "v=spf1 -all"]);
  });

  it.each(["ENODATA", "ENOTFOUND"])("answers no records for %s", async (code) => {
    vi.spyOn(Resolver.prototype, "resolveTxt").mockRejectedValue(dnsError(code));
    expect(await new DnsTxtResolver().txt("_car.acme.example")).toEqual([]);
  });

  it("lets any other failure through, so a check can say the lookup failed", async () => {
    vi.spyOn(Resolver.prototype, "resolveTxt").mockRejectedValue(dnsError("ETIMEOUT"));
    await expect(new DnsTxtResolver().txt("_car.acme.example")).rejects.toThrow("ETIMEOUT");
  });
});
