import { describe, expect, it } from "vitest";
import { countOf, formatDate, formatDateTime, sentenceList, versionList } from "@/lib/format";
import { authoritiesPath, authorityPath } from "@/lib/paths";
import { changeSummary, definitionCategory, lifecycle, origin, signIn, transport, visibility } from "@/lib/registry-labels";

describe("format", () => {
  it("writes dates and times as the boards do", () => {
    expect(formatDate("2026-11-12T15:20:00Z")).toBe("12 Nov 2026");
    expect(formatDateTime("2026-12-21T18:00:00Z")).toBe("21 Dec 2026, 18:00");
    expect(formatDate("2026-09-30T10:00:00Z")).toBe("30 Sep 2026");
    expect(formatDateTime("2026-03-01T00:05:00Z")).toBe("1 Mar 2026, 00:05");
  });

  it("counts in words, singular and plural", () => {
    expect(countOf(1, "authority", "authorities")).toBe("1 authority");
    expect(countOf(6, "authority", "authorities")).toBe("6 authorities");
  });

  it("joins phrases as one sentence", () => {
    expect(sentenceList(["Publisher identity", "Endpoint control"])).toBe("Publisher identity, endpoint control");
    expect(versionList("MCP", ["2026-07-28", "2025-11-25"])).toBe("MCP 2026-07-28, 2025-11-25");
  });
});

describe("registry labels", () => {
  it("summarises what a version changed", () => {
    expect(changeSummary({ version: "1", changedFields: [] })).toBe("First registration");
    expect(changeSummary({ version: "2", changedFields: ["mcpEndpoints"] })).toBe("Changed the endpoints");
    expect(changeSummary({ version: "3", changedFields: ["scope", "mcpEndpoints", "custom"] })).toBe("Changed the scope, endpoints and custom");
    expect(changeSummary({ version: "4", changedFields: [] })).toBe("No change to the description");
  });

  it("describes sign-in, transport, visibility and origin", () => {
    expect(signIn({ authentication: { required: true, schemes: ["oauth2"] }, connectionRequirements: ["OAuth scopes: a.read"] })).toEqual({
      method: "OAuth 2.1",
      requirements: ["OAuth scopes: a.read"],
    });
    expect(signIn({ authentication: { required: true, schemes: ["mtls", "oauth2"] } })).toEqual({ method: "Mutual TLS or OAuth 2.1", requirements: [] });
    expect(signIn({ authentication: { required: false } })).toEqual({ method: "None", requirements: [] });
    expect(signIn({})).toEqual({ method: "Not stated", requirements: [] });
    expect(transport("streamable-http")).toBe("Streamable HTTP");
    expect(visibility({ level: "signed-in" })).toBe("Everyone signed in to this registry");
    expect(visibility({ level: "groups", groups: ["finance", "audit"] })).toBe("Members of finance, audit");
    expect(visibility(undefined)).toBe("Anyone, without signing in");
    expect(origin("https://registry.test", "https://registry.test")).toBe("Registered here directly");
    expect(origin("https://globex.example/registry", "https://registry.test")).toBe("Copied from https://globex.example/registry");
  });

  it("tones the usual lifecycles and keeps others as written", () => {
    expect(lifecycle("current")).toEqual({ label: "Current", tone: "good" });
    expect(lifecycle("deprecated")).toEqual({ label: "Deprecated", tone: "attention" });
    expect(lifecycle("approved")).toEqual({ label: "Approved", tone: "neutral" });
    expect(definitionCategory("relationship-type")).toBe("Relationship types");
    expect(definitionCategory("other")).toBe("other");
  });
});

describe("paths", () => {
  it("encodes the identifier and names the tab", () => {
    expect(authorityPath("urn:car:acme.example:architecture")).toBe("/authorities/urn%3Acar%3Aacme.example%3Aarchitecture");
    expect(authorityPath("urn:car:a:b", "history")).toBe("/authorities/urn%3Acar%3Aa%3Ab/history");
  });

  it("puts only the filters that are set in the address", () => {
    expect(authoritiesPath()).toBe("/");
    expect(authoritiesPath({ domain: "data", registration: "withdrawn" })).toBe("/?domain=data&status=withdrawn");
  });
});
