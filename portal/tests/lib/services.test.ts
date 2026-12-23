import { describe, expect, it } from "vitest";
import { ApiError } from "@/services/api-error";
import { shouldRetry } from "@/services/query-client";
import { createRegistryClient, unwrap } from "@/services/registry-client";
import { PAGE_SIZE, RegistryService } from "@/services/registry.service";
import { description, problem, result } from "../support/fixtures";
import { authorities, FakeRegistry } from "../support/fake-registry";

const ORIGIN = "http://registry.test";
const serviceOver = (registry: FakeRegistry) => new RegistryService(createRegistryClient({ baseUrl: ORIGIN, fetch: registry.fetch }));

describe("RegistryService", () => {
  it("asks for authorities sorted by name, one page at a time, with only the filters set", async () => {
    const registry = new FakeRegistry().on(/^\/v1\/authorities$/, authorities([]));
    await serviceOver(registry).listAuthorities({ q: "architecture", domain: "urn:car:domain:data", registration: "withdrawn" }, "next-page");
    const [url] = registry.requests;
    expect(url?.pathname).toBe("/v1/authorities");
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      sort: "name",
      limit: String(PAGE_SIZE),
      q: "architecture",
      domain: "urn:car:domain:data",
      registration: "withdrawn",
      cursor: "next-page",
    });
    await serviceOver(registry).listAuthorities({});
    expect(Object.fromEntries(registry.requests[1]?.searchParams ?? [])).toEqual({ sort: "name", limit: String(PAGE_SIZE) });
  });

  it("percent-encodes the identifier in the path", async () => {
    const registry = new FakeRegistry().on(/^\/v1\/authorities\/[^/]+$/, { body: description() });
    const answer = await serviceOver(registry).getAuthority("urn:car:acme.example:architecture");
    expect(registry.requests[0]?.pathname).toBe("/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture");
    expect(answer.cad.name).toBe("Enterprise Architecture Authority");
  });

  it("reads the specification's discovery page as the portal's page: hasMore is a partial result", async () => {
    const registry = new FakeRegistry().on(/^\/v1\/authorities$/, authorities([result()], { hasMore: true, nextCursor: "p2", total: 7 }));
    expect(await serviceOver(registry).listAuthorities({})).toEqual({ items: [result()], completeness: "partial", nextCursor: "p2", total: 7 });
    const last = new FakeRegistry().on(/^\/v1\/authorities$/, authorities([result()]));
    expect(await serviceOver(last).listAuthorities({})).toEqual({ items: [result()], completeness: "complete", total: 1 });
  });

  it("throws the registry's problem as an ApiError", async () => {
    const registry = new FakeRegistry().on(/^\/v1\/domains$/, { status: 429, body: problem(429, "Too many requests", "Slow down.") });
    const error = await serviceOver(registry).listDomains().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, problem: { title: "Too many requests", detail: "Slow down." } });
    expect((error as ApiError).isTransient).toBe(true);
  });
});

describe("unwrap", () => {
  it("turns a network failure into an ApiError with status 0", async () => {
    const error = await unwrap(Promise.reject(new TypeError("fetch failed"))).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).isTransient).toBe(true);
  });
});

describe("shouldRetry", () => {
  it("retries what a retry can fix, at most twice, and never a refusal", () => {
    expect(shouldRetry(0, new ApiError(503, {}))).toBe(true);
    expect(shouldRetry(1, new ApiError(429, {}))).toBe(true);
    expect(shouldRetry(2, new ApiError(503, {}))).toBe(false);
    expect(shouldRetry(0, new ApiError(404, {}))).toBe(false);
    expect(shouldRetry(0, new ApiError(400, {}))).toBe(false);
    expect(shouldRetry(0, new Error("bug"))).toBe(false);
  });
});
